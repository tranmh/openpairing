import { describe, expect, it, vi } from "vitest";
import {
  LiveChessConnection,
  normalizeLiveChessUrl,
  type SocketLike,
} from "../client";
import { testLiveChessConnection } from "../supervisor";

/** A controllable fake socket: tests drive open/message/error/close manually. */
class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((err: unknown) => void) | null = null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null = null;
  sent: string[] = [];
  closed = false;
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
}

describe("normalizeLiveChessUrl", () => {
  it("adds ws:// + default port + api path to a bare host", () => {
    expect(normalizeLiveChessUrl("192.168.1.50")).toBe("ws://192.168.1.50:1982/api/v1.0");
  });
  it("keeps an explicit port and adds the api path", () => {
    expect(normalizeLiveChessUrl("host:9000")).toBe("ws://host:9000/api/v1.0");
  });
  it("preserves a full ws URL with a path", () => {
    expect(normalizeLiveChessUrl("ws://host:1982/api/v1.0")).toBe("ws://host:1982/api/v1.0");
  });
  it("upgrades http(s) to ws(s)", () => {
    expect(normalizeLiveChessUrl("https://host:8443/api/v1.0")).toBe("wss://host:8443/api/v1.0");
  });
  it("rejects empty input", () => {
    expect(() => normalizeLiveChessUrl("  ")).toThrow();
  });
});

describe("LiveChessConnection", () => {
  it("connects, sends the handshake on open, and routes feed messages", () => {
    const fake = new FakeSocket();
    const feeds: unknown[] = [];
    const statuses: string[] = [];
    const conn = new LiveChessConnection({
      url: "ws://x/api/v1.0",
      socketFactory: () => fake,
      onFeed: (p) => void feeds.push(p),
      onStatus: (s) => statuses.push(s),
    });
    conn.start();
    expect(statuses).toContain("CONNECTING");

    fake.onopen!();
    expect(statuses).toContain("OPEN");
    expect(fake.sent.length).toBeGreaterThanOrEqual(1); // handshake sent

    fake.onmessage!({
      data: JSON.stringify({
        response: "feed",
        param: { board: 1, result: "*", pairing: [], moves: [{ san: "e4" }] },
      }),
    });
    expect(feeds).toHaveLength(1);

    // Non-feed messages are ignored.
    fake.onmessage!({ data: JSON.stringify({ response: "ack" }) });
    expect(feeds).toHaveLength(1);

    conn.stop();
    expect(fake.closed).toBe(true);
    expect(statuses.at(-1)).toBe("CLOSED");
  });

  it("reconnects with exponential backoff on close, until stopped", () => {
    const sockets: FakeSocket[] = [];
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const conn = new LiveChessConnection({
      url: "ws://x/api/v1.0",
      socketFactory: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      onFeed: () => {},
      setTimer: (fn, ms) => {
        timers.push({ fn, ms });
        return timers.length - 1;
      },
      clearTimer: () => {},
      baseBackoffMs: 1000,
      maxBackoffMs: 10000,
    });
    conn.start();
    expect(sockets).toHaveLength(1);

    // First close → schedule reconnect at base delay.
    sockets[0].onclose!({ code: 1006 });
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(1000);
    timers[0].fn(); // fire reconnect
    expect(sockets).toHaveLength(2);

    // Second close → backoff doubles.
    sockets[1].onclose!({ code: 1006 });
    expect(timers[1].ms).toBe(2000);
    timers[1].fn();
    expect(sockets).toHaveLength(3);

    // Stop prevents further reconnects.
    conn.stop();
    sockets[2].onclose!({ code: 1006 });
    expect(timers).toHaveLength(2); // no new timer scheduled after stop
  });

  it("caps backoff at maxBackoffMs", () => {
    const sockets: FakeSocket[] = [];
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const conn = new LiveChessConnection({
      url: "ws://x/api/v1.0",
      socketFactory: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      onFeed: () => {},
      setTimer: (fn, ms) => {
        timers.push({ fn, ms });
        return timers.length - 1;
      },
      clearTimer: () => {},
      baseBackoffMs: 1000,
      maxBackoffMs: 3000,
    });
    conn.start();
    // Drive 5 close→reconnect rounds; the delay must plateau at the cap.
    for (let round = 0; round < 5; round++) {
      sockets[sockets.length - 1].onclose!({ code: 1006 });
      timers[timers.length - 1].fn();
    }
    const delays = timers.map((t) => t.ms);
    expect(delays.slice(0, 3)).toEqual([1000, 2000, 4000].map((d) => Math.min(d, 3000)));
    expect(delays.at(-1)).toBe(3000);
  });
});

describe("testLiveChessConnection", () => {
  it("resolves ok on first open", async () => {
    const fake = new FakeSocket();
    const promise = testLiveChessConnection("host:1982", { socketFactory: () => fake });
    fake.onopen!();
    await expect(promise).resolves.toEqual({ ok: true });
    expect(fake.closed).toBe(true);
  });

  it("resolves not-ok on close", async () => {
    const fake = new FakeSocket();
    const promise = testLiveChessConnection("host:1982", { socketFactory: () => fake });
    fake.onclose!({ code: 1006, reason: "refused" });
    await expect(promise).resolves.toEqual({ ok: false, error: "refused" });
  });

  it("rejects an invalid address without opening a socket", async () => {
    const factory = vi.fn();
    const result = await testLiveChessConnection("not a host", { socketFactory: factory });
    expect(result.ok).toBe(false);
    expect(factory).not.toHaveBeenCalled();
  });
});
