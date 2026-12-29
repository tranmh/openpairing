/**
 * Nominations for the lock-in rule (SVW WTO § 12 (3) Satz 3: "Nach
 * dreimaliger Nominierung eines Spielers in einer ranghöheren Mannschaft …"):
 * a nomination is the naming in a match's lineup (the match report), with or
 * without a result, counted by the club team number of the lineup's side.
 * Not counted: the match being judged, a lineup held for the director (open
 * blocks), a match on or after the judged match's date when both are dated.
 */
import { describe, expect, it } from "vitest";
import { crossTeamFactsOf, type CrossTeamRows } from "../lineup-load";

const day = (d: string) => new Date(`${d}T12:00:00Z`);
const lineup = (matchId: string, team: number | null, ids: string[], extra: { at?: Date | null; held?: boolean } = {}) => ({
  matchId,
  team,
  entries: ids.map((squadEntryId, i) => ({ board: i + 1, squadEntryId, playerId: null, name: squadEntryId, rank: null, teamNumber: null, isGuest: false })),
  at: extra.at ?? null,
  held: extra.held ?? false,
});
const rows = (lineups: CrossTeamRows["lineups"]): CrossTeamRows => ({ persons: new Set(["r", "x"]), personOf: new Map(), boards: [], lineups });
const nominations = (r: CrossTeamRows, input: { excludeMatchId?: string | null; matchDate?: Date | null } = {}) =>
  crossTeamFactsOf(r, { scope: "season", excludeMatchId: input.excludeMatchId ?? null, matchDate: input.matchDate ?? null }).nominations;

describe("nominations (§ 12 (3) Satz 3)", () => {
  it("every lineup naming the person counts for its side's team, results or not", () => {
    const n = nominations(rows([lineup("m1", 1, ["r", "x"]), lineup("m2", 1, ["r"]), lineup("m3", 2, ["r"])]));
    expect(Object.fromEntries(n.get("r")!)).toEqual({ 1: 2, 2: 1 });
    expect(Object.fromEntries(n.get("x")!)).toEqual({ 1: 1 });
  });

  it("not the judged match, not a lineup held for the director, not a side without a club team", () => {
    const n = nominations(rows([lineup("m1", 1, ["r"]), lineup("m2", 1, ["r"], { held: true }), lineup("m3", null, ["r"])]), { excludeMatchId: "m1" });
    expect(n.get("r")).toBeUndefined();
  });

  it("dated matches: only those before the judged match; an undated one always counts", () => {
    const r = rows([lineup("m1", 1, ["r"], { at: day("2026-10-01") }), lineup("m2", 1, ["r"], { at: day("2026-11-01") }), lineup("m3", 1, ["r"])]);
    expect(nominations(r, { matchDate: day("2026-10-15") }).get("r")!.get(1)).toBe(2);
    expect(nominations(r, { matchDate: day("2026-12-01") }).get("r")!.get(1)).toBe(3);
  });
});
