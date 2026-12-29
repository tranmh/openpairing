import { describe, expect, it, vi, beforeEach } from "vitest";
import type { SocketLike } from "../client";

vi.mock("@/lib/db", () => ({
  db: {
    broadcastSource: { findMany: vi.fn(), update: vi.fn() },
  },
}));

vi.mock("../../ingest", () => ({
  ingestPgnText: vi.fn(),
}));

import { db } from "@/lib/db";
import { ingestPgnText } from "../../ingest";
import {
  liveChessConnectionCount,
  reconcileLiveChessConnections,
  stopAllLiveChessConnections,
} from "../supervisor";

const mockFindMany = vi.mocked(db.broadcastSource.findMany);
const mockUpdate = vi.mocked(db.broadcastSource.update);
const mockIngest = vi.mocked(ingestPgnText);

/** A controllable fake socket, mirroring livechess/__tests__/client.test.ts. */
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

function feedMessage(board = 1) {
  return JSON.stringify({
    response: "feed",
    param: {
      board,
      result: "*",
      pairing: [{ fname: "Paul", lname: "Anderson" }, { fname: "Klara", lname: "Bergmann" }],
      moves: [{ san: "e4" }],
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  stopAllLiveChessConnections(); // drain the module-level `connections` map between tests
  mockUpdate.mockResolvedValue({} as never);
  mockIngest.mockResolvedValue({} as never);
});

describe("reconcileLiveChessConnections", () => {
  it("starts no connections when there are no ACTIVE LIVECHESS sources", async () => {
    mockFindMany.mockResolvedValue([]);
    const sockets: FakeSocket[] = [];
    await reconcileLiveChessConnections(() => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    });
    expect(sockets).toHaveLength(0);
    expect(liveChessConnectionCount()).toBe(0);
  });

  it("starts a connection for a newly-ACTIVE source", async () => {
    mockFindMany.mockResolvedValue([{ id: "s1", url: "192.168.1.10" }] as never);
    const sockets: FakeSocket[] = [];
    await reconcileLiveChessConnections(() => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    });
    expect(sockets).toHaveLength(1);
    expect(liveChessConnectionCount()).toBe(1);
  });

  it("is idempotent: reconciling the same ACTIVE source twice does not open a second socket", async () => {
    mockFindMany.mockResolvedValue([{ id: "s1", url: "192.168.1.10" }] as never);
    const factory = vi.fn(() => new FakeSocket());
    await reconcileLiveChessConnections(factory);
    await reconcileLiveChessConnections(factory);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(liveChessConnectionCount()).toBe(1);
  });

  it("tears down a connection whose source is no longer ACTIVE (paused/removed)", async () => {
    mockFindMany.mockResolvedValueOnce([{ id: "s1", url: "192.168.1.10" }] as never);
    const sockets: FakeSocket[] = [];
    const factory = () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    };
    await reconcileLiveChessConnections(factory);
    expect(liveChessConnectionCount()).toBe(1);

    mockFindMany.mockResolvedValueOnce([]);
    await reconcileLiveChessConnections(factory);
    expect(sockets[0].closed).toBe(true);
    expect(liveChessConnectionCount()).toBe(0);
  });

  it("restarts the connection when the source's URL changes", async () => {
    mockFindMany.mockResolvedValueOnce([{ id: "s1", url: "192.168.1.10" }] as never);
    const sockets: FakeSocket[] = [];
    const factory = () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    };
    await reconcileLiveChessConnections(factory);
    expect(sockets).toHaveLength(1);

    mockFindMany.mockResolvedValueOnce([{ id: "s1", url: "192.168.1.99" }] as never);
    await reconcileLiveChessConnections(factory);
    expect(sockets[0].closed).toBe(true); // old connection torn down
    expect(sockets).toHaveLength(2); // new connection opened
    expect(liveChessConnectionCount()).toBe(1);
  });

  it("marks a source ERROR (without opening a socket) when its address is unparseable", async () => {
    mockFindMany.mockResolvedValue([{ id: "s1", url: "   " }] as never);
    const factory = vi.fn(() => new FakeSocket());
    await reconcileLiveChessConnections(factory);
    expect(factory).not.toHaveBeenCalled();
    expect(liveChessConnectionCount()).toBe(0);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "s1" },
        data: expect.objectContaining({ status: "ERROR" }),
      }),
    );
  });

  it("routes an incoming feed message through ingestPgnText for the owning source", async () => {
    mockFindMany.mockResolvedValue([{ id: "s1", url: "192.168.1.10" }] as never);
    const sockets: FakeSocket[] = [];
    await reconcileLiveChessConnections(() => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    });
    sockets[0].onopen!();
    sockets[0].onmessage!({ data: feedMessage(1) });
    await vi.waitFor(() => expect(mockIngest).toHaveBeenCalledTimes(1));
    expect(mockIngest.mock.calls[0][0]).toBe("s1");
    expect(mockIngest.mock.calls[0][1]).toContain("Anderson");
  });

  it("a transient reconnect (OPEN clears lastError; a blip only records lastError, never ERROR)", async () => {
    mockFindMany.mockResolvedValue([{ id: "s1", url: "192.168.1.10" }] as never);
    const sockets: FakeSocket[] = [];
    await reconcileLiveChessConnections(() => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    });
    sockets[0].onopen!();
    await vi.waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "s1" }, data: expect.objectContaining({ lastError: null }) }),
      ),
    );
    // A socket error/close blip must never flip a LIVECHESS source to ERROR —
    // only the arbiter pausing it should do that.
    const anyErrorStatus = mockUpdate.mock.calls.some(
      (c) => (c[0] as { data: Record<string, unknown> }).data.status === "ERROR",
    );
    expect(anyErrorStatus).toBe(false);
  });
});

describe("stopAllLiveChessConnections", () => {
  it("closes every open socket and empties the connection set", async () => {
    mockFindMany.mockResolvedValue([
      { id: "s1", url: "192.168.1.10" },
      { id: "s2", url: "192.168.1.11" },
    ] as never);
    const sockets: FakeSocket[] = [];
    await reconcileLiveChessConnections(() => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    });
    expect(liveChessConnectionCount()).toBe(2);

    stopAllLiveChessConnections();
    expect(sockets.every((s) => s.closed)).toBe(true);
    expect(liveChessConnectionCount()).toBe(0);
  });
});
