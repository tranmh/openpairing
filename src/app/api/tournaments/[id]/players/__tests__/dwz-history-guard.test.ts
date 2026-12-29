import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

/** GET .../players/[playerId]/dwz-history had no guard; it is read-tier now. */

const mockRequireRead = vi.fn();
const mockLoad = vi.fn();

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: (...a: unknown[]) => mockRequireRead(...a),
}));
vi.mock("@/lib/dwz/loader", () => ({
  loadPlayerDwzHistory: (...a: unknown[]) => mockLoad(...a),
}));

import { GET } from "../[playerId]/dwz-history/route";

const ctx = { params: Promise.resolve({ id: "t1", playerId: "p1" }) };

beforeEach(() => {
  mockRequireRead.mockReset();
  mockLoad.mockReset();
});

describe("GET /api/tournaments/[id]/players/[playerId]/dwz-history", () => {
  it("returns the guard's error and never loads data for anonymous callers", async () => {
    mockRequireRead.mockResolvedValue({
      error: NextResponse.json({ error: "unauthorized" }, { status: 401 }),
    });
    const res = await GET(new Request("http://x"), ctx);
    expect(res.status).toBe(401);
    expect(mockRequireRead).toHaveBeenCalledWith("t1");
    expect(mockLoad).not.toHaveBeenCalled();
  });

  it("403s non-manage roles", async () => {
    mockRequireRead.mockResolvedValue({
      error: NextResponse.json({ error: "forbidden" }, { status: 403 }),
    });
    const res = await GET(new Request("http://x"), ctx);
    expect(res.status).toBe(403);
    expect(mockLoad).not.toHaveBeenCalled();
  });

  it("serves read-tier callers (incl. READ_ONLY foreign arbiters)", async () => {
    mockRequireRead.mockResolvedValue({
      session: { user: { id: "u1" } },
      tournament: { id: "t1", createdById: "other" },
      access: "READ_ONLY",
    });
    mockLoad.mockResolvedValue({ rows: [] });
    const res = await GET(new Request("http://x"), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rows: [] });
    // A dashboard read: every entered captain result (team leagues, Phase 6 item 7).
    expect(mockLoad).toHaveBeenCalledWith("t1", "p1", { publicView: false });
  });

  it("404s an unknown player", async () => {
    mockRequireRead.mockResolvedValue({
      session: { user: { id: "u1" } },
      tournament: { id: "t1", createdById: "u1" },
      access: "OWNER",
    });
    mockLoad.mockResolvedValue(null);
    const res = await GET(new Request("http://x"), ctx);
    expect(res.status).toBe(404);
  });
});
