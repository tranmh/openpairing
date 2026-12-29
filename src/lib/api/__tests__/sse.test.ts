import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SSE_HEARTBEAT_MS, sseStream, type SseSend } from "../sse";

const decoder = new TextDecoder();

async function readChunk(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string | null> {
  const { value, done } = await reader.read();
  return done ? null : decoder.decode(value);
}

describe("sseStream", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("answers with the SSE headers and sends the initial events framed", async () => {
    const controller = new AbortController();
    const response = sseStream(controller, (send) => {
      send("game", { id: "g1" });
      return () => {};
    });
    expect(response.headers.get("Content-Type")).toBe("text/event-stream");
    expect(response.headers.get("Cache-Control")).toBe("no-cache, no-transform");
    expect(response.headers.get("Connection")).toBe("keep-alive");
    expect(response.headers.get("X-Accel-Buffering")).toBe("no");
    const reader = response.body!.getReader();
    expect(await readChunk(reader)).toBe('event: game\ndata: {"id":"g1"}\n\n');
    controller.abort();
  });

  it("sends a comment heartbeat every 25 s", async () => {
    const controller = new AbortController();
    const reader = sseStream(controller, () => () => {}).body!.getReader();
    vi.advanceTimersByTime(SSE_HEARTBEAT_MS - 1);
    const pending = readChunk(reader);
    vi.advanceTimersByTime(1);
    expect(await pending).toBe(": ping\n\n");
    controller.abort();
  });

  it("cleans up once on abort: unsubscribes, stops the heartbeat, closes; later sends are ignored", async () => {
    const controller = new AbortController();
    const unsubscribe = vi.fn();
    let send: SseSend = () => {};
    const reader = sseStream(controller, (s) => {
      send = s;
      return unsubscribe;
    }).body!.getReader();
    controller.abort();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(() => send("game", {})).not.toThrow();
    expect(await readChunk(reader)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cleans up once when the stream is cancelled", async () => {
    const controller = new AbortController();
    const unsubscribe = vi.fn();
    const response = sseStream(controller, () => unsubscribe);
    await response.body!.cancel();
    controller.abort();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not open for a request already aborted", () => {
    const controller = new AbortController();
    controller.abort();
    const open = vi.fn(() => () => {});
    sseStream(controller, open);
    expect(open).not.toHaveBeenCalled();
  });
});
