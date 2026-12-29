import { describe, it, expect } from "vitest";
import {
  generateTeamBracket,
  generateTeamKoRoundPairings,
  buildTeamOpponentHistory,
  type KoTeam,
} from "../team-knockout";

// ─── Follow-up to Bug 6b — team KO color balance on rematches ─────
//
// Same contract as `generateKoRoundPairings`, but at the team level. Team
// KO is single-elimination only (DOUBLE_ELIMINATION + KNOCKOUT_TEAM is
// rejected at the rounds API), so team rematches only happen via 3rd-place
// / consolation rounds today. We still wire the history through for
// symmetry with individual KO and to defend against future bracket
// formats.
//
// Contract:
//   - Optional `opponentHistory` keyed by an unordered pair of team IDs,
//     recording how many "HOME" assignments each team has had against the
//     specific other team. (Within `OpponentHistory` the count is named
//     "whites" for the individual case; team callers reuse the same map
//     shape with team IDs and home-count semantics.)
//   - For game 1 of a new match: home goes to whichever team has been
//     "away" more often against this opponent. Tie → slot-based.
//   - Within a single multi-game match, games still alternate exactly as
//     before, anchored to whichever side got game-1 home.

function makeTeams(count: number): KoTeam[] {
  return Array.from({ length: count }, (_, i) => ({
    teamId: `t${i + 1}`,
    avgRating: 2000 - i * 100,
    seed: i + 1,
  }));
}

describe("generateTeamKoRoundPairings — color balance on rematches", () => {
  // ─── Behavior unchanged when there's no history ─────
  describe("no prior history", () => {
    it("uses slot-based assignment when no history map is passed", () => {
      const slots = generateTeamBracket(makeTeams(4));
      const round = generateTeamKoRoundPairings(slots, 1);
      expect(round.matches[0].homeTeamId).toBe("t1");
      expect(round.matches[0].awayTeamId).toBe("t4");
      expect(round.matches[1].homeTeamId).toBe("t2");
      expect(round.matches[1].awayTeamId).toBe("t3");
    });

    it("uses slot-based assignment when history map is empty", () => {
      const slots = generateTeamBracket(makeTeams(4));
      const round = generateTeamKoRoundPairings(slots, 1, new Map());
      expect(round.matches[0].homeTeamId).toBe("t1");
      expect(round.matches[0].awayTeamId).toBe("t4");
      expect(round.matches[1].homeTeamId).toBe("t2");
      expect(round.matches[1].awayTeamId).toBe("t3");
    });

    it("uses slot-based assignment when history contains unrelated opponents", () => {
      // t1 has prior team-vs-team encounters against tX, not t4.
      const history = buildTeamOpponentHistory([
        { homeTeamId: "t1", awayTeamId: "tX" },
        { homeTeamId: "t1", awayTeamId: "tX" },
      ]);
      const slots = generateTeamBracket(makeTeams(4));
      const round = generateTeamKoRoundPairings(slots, 1, history);
      expect(round.matches[0].homeTeamId).toBe("t1");
      expect(round.matches[0].awayTeamId).toBe("t4");
    });

    it("multi-game match without history alternates as before", () => {
      const slots = generateTeamBracket(makeTeams(2));
      const round = generateTeamKoRoundPairings(slots, 2);
      expect(round.matches[0].homeTeamId).toBe("t1");
      expect(round.matches[0].awayTeamId).toBe("t2");
      expect(round.matches[1].homeTeamId).toBe("t2");
      expect(round.matches[1].awayTeamId).toBe("t1");
    });
  });

  // ─── One prior encounter ────────────────────────────
  describe("one prior team-vs-team encounter", () => {
    it("flips home/away when slot-A team was previously home", () => {
      // t1 was HOME vs t4 previously. In the rematch t1 should be AWAY.
      const history = buildTeamOpponentHistory([
        { homeTeamId: "t1", awayTeamId: "t4" },
      ]);
      const slots = generateTeamBracket(makeTeams(4));
      const round = generateTeamKoRoundPairings(slots, 1, history);
      // Slot-based would have placed t1 home again — fix should flip it.
      expect(round.matches[0].homeTeamId).toBe("t4");
      expect(round.matches[0].awayTeamId).toBe("t1");
      // t2 vs t3 has no history — unchanged.
      expect(round.matches[1].homeTeamId).toBe("t2");
      expect(round.matches[1].awayTeamId).toBe("t3");
    });

    it("keeps slot-based assignment when slot-A team was previously away", () => {
      // t4 was HOME vs t1 previously → t1 has 0 homes, t4 has 1 home.
      // Slot-based default already gives t1 home, which matches the
      // balance heuristic.
      const history = buildTeamOpponentHistory([
        { homeTeamId: "t4", awayTeamId: "t1" },
      ]);
      const slots = generateTeamBracket(makeTeams(4));
      const round = generateTeamKoRoundPairings(slots, 1, history);
      expect(round.matches[0].homeTeamId).toBe("t1");
      expect(round.matches[0].awayTeamId).toBe("t4");
    });
  });

  // ─── Multiple prior encounters (unbalanced) ─────────
  describe("multiple prior encounters — unbalanced", () => {
    it("gives away to the team with more homes (2 H, 1 A)", () => {
      // t1 has 2 home + 1 away against t4 → next encounter t1 = AWAY.
      const history = buildTeamOpponentHistory([
        { homeTeamId: "t1", awayTeamId: "t4" },
        { homeTeamId: "t1", awayTeamId: "t4" },
        { homeTeamId: "t4", awayTeamId: "t1" },
      ]);
      const slots = generateTeamBracket(makeTeams(4));
      const round = generateTeamKoRoundPairings(slots, 1, history);
      expect(round.matches[0].homeTeamId).toBe("t4");
      expect(round.matches[0].awayTeamId).toBe("t1");
    });

    it("gives home to the team with more aways (1 H, 2 A)", () => {
      const history = buildTeamOpponentHistory([
        { homeTeamId: "t1", awayTeamId: "t4" },
        { homeTeamId: "t4", awayTeamId: "t1" },
        { homeTeamId: "t4", awayTeamId: "t1" },
      ]);
      const slots = generateTeamBracket(makeTeams(4));
      const round = generateTeamKoRoundPairings(slots, 1, history);
      expect(round.matches[0].homeTeamId).toBe("t1");
      expect(round.matches[0].awayTeamId).toBe("t4");
    });
  });

  // ─── Balanced history → slot-based fallback ─────────
  describe("balanced history", () => {
    it("falls back to slot-based when history is balanced (1 H, 1 A)", () => {
      const history = buildTeamOpponentHistory([
        { homeTeamId: "t1", awayTeamId: "t4" },
        { homeTeamId: "t4", awayTeamId: "t1" },
      ]);
      const slots = generateTeamBracket(makeTeams(4));
      const round = generateTeamKoRoundPairings(slots, 1, history);
      // Balanced → slot-based: t1 (top seed) gets home.
      expect(round.matches[0].homeTeamId).toBe("t1");
      expect(round.matches[0].awayTeamId).toBe("t4");
    });
  });

  // ─── Multi-game match still alternates correctly ────
  describe("multi-game match with history", () => {
    it("anchors game 1 home via history, then alternates within the match", () => {
      // t1 was home vs t2 previously → t1 gets AWAY in game 1 of rematch.
      // Game 2 alternates back: t1 = HOME.
      const history = buildTeamOpponentHistory([
        { homeTeamId: "t1", awayTeamId: "t2" },
      ]);
      const slots = generateTeamBracket(makeTeams(2));
      const round = generateTeamKoRoundPairings(slots, 2, history);
      expect(round.matches).toHaveLength(2);
      expect(round.matches[0].homeTeamId).toBe("t2");
      expect(round.matches[0].awayTeamId).toBe("t1");
      expect(round.matches[1].homeTeamId).toBe("t1");
      expect(round.matches[1].awayTeamId).toBe("t2");
    });
  });

  // ─── Byes — no opponent, history can't apply ────────
  describe("byes", () => {
    it("ignores history for bye slots (null awayTeamId)", () => {
      const history = buildTeamOpponentHistory([
        { homeTeamId: "t1", awayTeamId: "t2" },
      ]);
      const slots = generateTeamBracket(makeTeams(3));
      const round = generateTeamKoRoundPairings(slots, 1, history);
      const byeMatch = round.matches.find((m) => m.awayTeamId === null);
      expect(byeMatch).toBeDefined();
      expect(byeMatch!.homeTeamId).toBe("t1");
    });
  });
});

describe("buildTeamOpponentHistory", () => {
  it("returns an empty map for no team pairings", () => {
    expect(buildTeamOpponentHistory([])).toEqual(new Map());
  });

  it("counts homes per team per opponent", () => {
    const history = buildTeamOpponentHistory([
      { homeTeamId: "a", awayTeamId: "b" },
      { homeTeamId: "a", awayTeamId: "b" },
      { homeTeamId: "b", awayTeamId: "a" },
      { homeTeamId: "a", awayTeamId: "c" },
    ]);
    // Exact key shape is an implementation detail (unordered pair), but the
    // map must hold exactly one entry per opponent pair: {a,b} and {a,c},
    // with per-team HOME counts — the opposing side materialised at 0 so
    // callers can subtract without tripping over `undefined` (same contract
    // as the individual-side buildOpponentHistory).
    expect(history.size).toBe(2);
    const counts = [...history.values()];
    // {a,b}: a was home twice, b once. {a,c}: a home once, c never.
    expect(counts).toContainEqual({ a: 2, b: 1 });
    expect(counts).toContainEqual({ a: 1, c: 0 });
  });

  it("ignores team pairings with null awayTeamId (team-bye rows)", () => {
    const history = buildTeamOpponentHistory([
      { homeTeamId: "a", awayTeamId: null },
      { homeTeamId: "a", awayTeamId: "b" },
    ]);
    // Bye rows mustn't feed rematch-balance; only the real {a,b} encounter
    // is recorded (a: 1 home, b materialised at 0).
    expect(history.size).toBe(1);
    expect([...history.values()]).toEqual([{ a: 1, b: 0 }]);
  });
});
