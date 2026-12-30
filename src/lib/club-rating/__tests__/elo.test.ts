import { computeClubRatings, expectedScore, rankMembers, type RatedGame } from "../elo";
import { CLUB_RATING_DEFAULTS, type ClubRatingConfig } from "../settings";

const config = (patch: Partial<ClubRatingConfig> = {}): ClubRatingConfig => ({ ...CLUB_RATING_DEFAULTS, ...patch });
let n = 0;
const game = (whiteId: string, blackId: string, result: RatedGame["result"], patch: Partial<RatedGame> = {}): RatedGame => ({
  id: `g${++n}`, mode: "BLITZ", whiteId, blackId, result, day: "2026-01-01", at: n, seq: 0, event: null, ...patch,
});
const rating = (c: ClubRatingConfig, games: RatedGame[], scope: "ALL" | "BLITZ" | "RAPID" | "STANDARD", id: string) =>
  computeClubRatings(c, ["a", "b", "c"], games).get(scope)!.get(id)!;

describe("the Elo formula", () => {
  test("defaults: 1500 and K 20, a win between equals moves both by 10", () => {
    const games = [game("a", "b", "WHITE_WIN")];
    expect(rating(config(), games, "BLITZ", "a")).toMatchObject({ rating: 1510, games: 1, wins: 1 });
    expect(rating(config(), games, "BLITZ", "b")).toMatchObject({ rating: 1490, games: 1, losses: 1 });
  });

  test("the second game is computed from the ratings after the first", () => {
    const games = [game("a", "b", "WHITE_WIN"), game("b", "a", "WHITE_WIN")];
    const expected = 1490 + 20 * (1 - expectedScore(1490, 1510));
    expect(rating(config(), games, "BLITZ", "b").rating).toBeCloseTo(expected, 10);
    expect(rating(config(), games, "BLITZ", "a").rating).toBeCloseTo(3000 - expected, 10);
  });

  test("a draw against a stronger player gains, start value and K are the club's", () => {
    const c = config({ startRating: 1200, kFactor: 40 });
    const games = [game("a", "b", "WHITE_WIN"), game("a", "b", "DRAW")];
    expect(rating(c, games.slice(0, 1), "BLITZ", "a").rating).toBe(1220);
    expect(rating(c, games, "BLITZ", "b").rating).toBeGreaterThan(1180);
  });
});

describe("variant PER_MODE", () => {
  test("every time control has its own rating; weights are ignored", () => {
    const c = config({ weightBlitz: 0.5 });
    const games = [game("a", "b", "WHITE_WIN"), game("a", "b", "BLACK_WIN", { mode: "RAPID" })];
    expect(rating(c, games, "BLITZ", "a").rating).toBe(1510);
    expect(rating(c, games, "RAPID", "a").rating).toBe(1490);
    expect(rating(c, games, "STANDARD", "a")).toMatchObject({ rating: 1500, games: 0 });
    expect([...computeClubRatings(c, ["a"], []).keys()]).toEqual(["STANDARD", "RAPID", "BLITZ"]);
  });
});

describe("variant COMBINED", () => {
  const c = config({ variant: "COMBINED", weightStandard: 1, weightRapid: 0.5, weightBlitz: 0.25 });
  test.each([["STANDARD", 1510], ["RAPID", 1505], ["BLITZ", 1502.5]] as const)("%s: K × weight", (mode, after) => {
    expect(rating(c, [game("a", "b", "WHITE_WIN", { mode })], "ALL", "a").rating).toBe(after);
  });
  test("one rating over all time controls; weight 0 leaves it unchanged", () => {
    const games = [game("a", "b", "WHITE_WIN", { mode: "STANDARD" }), game("a", "b", "WHITE_WIN", { mode: "BLITZ" })];
    expect(rating(c, games, "ALL", "a").games).toBe(2);
    expect(rating({ ...c, weightBlitz: 0 }, games, "ALL", "a").rating).toBe(1510);
    expect([...computeClubRatings(c, ["a"], []).keys()]).toEqual(["ALL"]);
  });
});

describe("recalculation", () => {
  const history = () => [
    game("a", "b", "WHITE_WIN", { id: "x1", day: "2026-01-01" }),
    game("b", "c", "WHITE_WIN", { id: "x2", day: "2026-01-02" }),
    game("c", "a", "DRAW", { id: "x3", day: "2026-01-03" }),
  ];
  test("play order counts, not the order of entry", () => {
    const [g1, g2, g3] = history();
    expect(computeClubRatings(config(), ["a", "b", "c"], [g3, g1, g2])).toEqual(computeClubRatings(config(), ["a", "b", "c"], [g1, g2, g3]));
  });
  test("a corrected early result changes every later step", () => {
    const [g1, g2, g3] = history();
    const before = rating(config(), [g1, g2, g3], "BLITZ", "c");
    const after = rating(config(), [{ ...g1, result: "BLACK_WIN" }, g2, g3], "BLITZ", "c");
    // c did not play the corrected game, but b's rating in the next game differs.
    expect(after.history[0].opponentRating).toBe(1510);
    expect(before.history[0].opponentRating).toBe(1490);
    expect(after.rating).not.toBe(before.rating);
  });
  test("a game entered later for an earlier day is computed at its day", () => {
    const [g1, g2, g3] = history();
    const late = game("a", "c", "WHITE_WIN", { day: "2025-12-31", at: 9e9 });
    expect(rating(config(), [g1, g2, g3, late], "BLITZ", "a").history[0].gameId).toBe(late.id);
  });
  test("changed settings apply from the first game on", () => {
    const games = history();
    expect(rating(config({ startRating: 1000 }), games, "BLITZ", "a").history[0]).toMatchObject({ before: 1000, after: 1010 });
    expect(rating(config({ kFactor: 32 }), games, "BLITZ", "a").history[0]).toMatchObject({ before: 1500, after: 1516 });
  });
});

test("the ranking: rounded ratings share a rank, members without a game come last", () => {
  const table = computeClubRatings(config(), ["a", "b", "c"], [game("a", "b", "DRAW")]).get("BLITZ")!;
  const rows = rankMembers(table, [{ id: "c", name: "C" }, { id: "b", name: "B" }, { id: "a", name: "A" }]);
  expect(rows.map((r) => [r.name, r.rank])).toEqual([["A", 1], ["B", 1], ["C", null]]);
});

test("games of people who are no members change nothing", () => {
  expect(rating(config(), [game("a", "stranger", "WHITE_WIN")], "BLITZ", "a").games).toBe(0);
});
