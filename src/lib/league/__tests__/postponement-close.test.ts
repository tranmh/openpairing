import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
const { closeRequestsOfDecidedMatches } = await import("../postponement-apply");

// Phase 3 review finding 9: a request of a match decided meanwhile is closed
// by the result writers (status CLOSED) — the one-open-request index and the
// pages no longer count it.
describe("closeRequestsOfDecidedMatches", () => {
  const rows = [
    { id: "played", teamPairing: { boardPairings: [{ result: "DRAW", blackPlayerId: "p2" }] } },
    { id: "open", teamPairing: { boardPairings: [{ result: "NOT_PLAYED", blackPlayerId: "p4" }] } },
    // The forfeit board `buildMatchBoards` writes for a team short of players: one side only.
    { id: "forfeit", teamPairing: { boardPairings: [{ result: "WHITE_FORFEIT_WIN", blackPlayerId: null }] } },
  ];
  const tx = () => ({ postponementRequest: { findMany: vi.fn(async () => rows), updateMany: vi.fn(async () => ({ count: 0 })) } });
  const now = new Date("2026-10-04T18:00:00Z");

  it("a round under way: only a match played at the board closes its request", async () => {
    const t = tx();
    expect(await closeRequestsOfDecidedMatches(t as never, "r1", "IN_PROGRESS", now)).toBe(1);
    expect(t.postponementRequest.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["played"] } }, data: { status: "CLOSED", decidedAt: now } });
  });

  it("a completed round decides every match: the forfeit-only match closes too", async () => {
    const t = tx();
    const closed = await closeRequestsOfDecidedMatches(t as never, "r1", "COMPLETED", now);
    const ids = (t.postponementRequest.updateMany.mock.calls[0] as unknown as [{ where: { id: { in: string[] } } }])[0].where.id.in;
    expect(closed).toBe(ids.length);
    expect(ids).toContain("played");
    expect(ids).toContain("forfeit");
  });

  it("nothing decided: no write", async () => {
    const t = { postponementRequest: { findMany: vi.fn(async () => [rows[1]]), updateMany: vi.fn() } };
    expect(await closeRequestsOfDecidedMatches(t as never, "r1", "PAIRED", now)).toBe(0);
    expect(t.postponementRequest.updateMany).not.toHaveBeenCalled();
  });
});
