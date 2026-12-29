import { describe, it, expect } from "vitest";
import { advancePlayers } from "../advancement";
import {
  applyManualResolutions,
  applyManualTeamResolutions,
} from "../manual-resolutions";
import { advanceTeams, type KoTeamMatchResult } from "../team-knockout";
import type { KoMatchResult } from "../types";

// ─── Winner→slot attribution (individual KNOCKOUT) ──────
//
// Regression tests for the misalignment bug: `advancePlayers` pushes
// winners only for decisive matches; a manually resolved tied match got
// its winner APPENDED at the end of `winners`, so any consumer that
// zipped `winners[i]` with `matchResults[i].slotNumber` positionally
// attributed every later winner to the wrong bracket slot. The contract
// is now explicit: `winnersBySlot` carries the slot number with each
// winner, and callers must consume that mapping.

/** 8-player round of 4 matches; slot 1 tied 1-1, slots 2-4 decisive. */
function quarterfinalsWithTiedSlot1(): KoMatchResult[] {
  return [
    { slotNumber: 1, playerAId: "p1", playerBId: "p8", playerAScore: 1, playerBScore: 1 },
    { slotNumber: 2, playerAId: "p4", playerBId: "p5", playerAScore: 1.5, playerBScore: 0.5 },
    { slotNumber: 3, playerAId: "p3", playerBId: "p6", playerAScore: 2, playerBScore: 0 },
    { slotNumber: 4, playerAId: "p2", playerBId: "p7", playerAScore: 0.5, playerBScore: 1.5 },
  ];
}

describe("advancePlayers winnersBySlot", () => {
  it("attributes each decisive winner to its bracket slot", () => {
    const advanced = advancePlayers(quarterfinalsWithTiedSlot1());
    expect(advanced.winnersBySlot).toEqual([
      { slotNumber: 2, winnerId: "p4" },
      { slotNumber: 3, winnerId: "p3" },
      { slotNumber: 4, winnerId: "p7" },
    ]);
    // Tied slot 1 is not attributed yet.
    expect(advanced.tiedMatches.map((m) => m.slotNumber)).toEqual([1]);
  });

  it("matches matchResults order when every match is decisive", () => {
    const results: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "a", playerBId: "b", playerAScore: 2, playerBScore: 0 },
      { slotNumber: 2, playerAId: "c", playerBId: "d", playerAScore: 0, playerBScore: 2 },
    ];
    const advanced = advancePlayers(results);
    expect(advanced.winnersBySlot).toEqual([
      { slotNumber: 1, winnerId: "a" },
      { slotNumber: 2, winnerId: "d" },
    ]);
  });

  it("attributes armageddon draw-odds winner to the correct slot", () => {
    const results: KoMatchResult[] = [
      { slotNumber: 3, playerAId: "w", playerBId: "b", playerAScore: 0.5, playerBScore: 0.5 },
    ];
    const advanced = advancePlayers(results, { armageddon: true });
    expect(advanced.winnersBySlot).toEqual([{ slotNumber: 3, winnerId: "b" }]);
  });
});

describe("applyManualResolutions winner→slot attribution", () => {
  it("resolved tied match is attributed to ITS slot, not appended past later slots", () => {
    // 8-player KNOCKOUT, koGamesPerMatch=2, MANUAL policy: R1 slot 1 ends
    // 1-1; slots 2-4 decisive. Arbiter resolves slot 1 → p1.
    const matchResults = quarterfinalsWithTiedSlot1();
    const advanced = advancePlayers(matchResults);
    applyManualResolutions(advanced, [{ slotNumber: 1, winnerId: "p1" }]);

    expect(advanced.tiedMatches).toEqual([]);

    // Explicit mapping: every winner sits on the slot they actually won.
    const bySlot = new Map(
      advanced.winnersBySlot.map((w) => [w.slotNumber, w.winnerId]),
    );
    expect(bySlot.get(1)).toBe("p1");
    expect(bySlot.get(2)).toBe("p4");
    expect(bySlot.get(3)).toBe("p3");
    expect(bySlot.get(4)).toBe("p7");
    expect(advanced.winnersBySlot).toHaveLength(4);

    // Documents the bug this replaces: the flat `winners` array appends the
    // manually resolved winner LAST, so the old positional zip
    // (winners[i] ↔ matchResults[i].slotNumber) would have paired the
    // semifinals wrong: slot1→p4, slot2→p3, slot3→p7, slot4→p1.
    expect(advanced.winners).toEqual(["p4", "p3", "p7", "p1"]);
    const positionalZip = matchResults.map((m, i) => ({
      slotNumber: m.slotNumber,
      winnerId: advanced.winners[i],
    }));
    expect(positionalZip).not.toEqual(
      [...advanced.winnersBySlot].sort((a, b) => a.slotNumber - b.slotNumber),
    );
  });

  it("keeps the loser attribution consistent for the resolved match", () => {
    const advanced = advancePlayers(quarterfinalsWithTiedSlot1());
    applyManualResolutions(advanced, [{ slotNumber: 1, winnerId: "p8" }]);
    const bySlot = new Map(
      advanced.winnersBySlot.map((w) => [w.slotNumber, w.winnerId]),
    );
    expect(bySlot.get(1)).toBe("p8");
    expect(advanced.losers).toContain("p1");
  });

  it("leaves unresolved tied matches out of winnersBySlot", () => {
    const matchResults: KoMatchResult[] = [
      { slotNumber: 1, playerAId: "p1", playerBId: "p2", playerAScore: 1, playerBScore: 1 },
      { slotNumber: 2, playerAId: "p3", playerBId: "p4", playerAScore: 1, playerBScore: 1 },
      { slotNumber: 3, playerAId: "p5", playerBId: "p6", playerAScore: 2, playerBScore: 0 },
    ];
    const advanced = advancePlayers(matchResults);
    applyManualResolutions(advanced, [{ slotNumber: 2, winnerId: "p4" }]);

    expect(advanced.tiedMatches.map((m) => m.slotNumber)).toEqual([1]);
    expect(new Map(advanced.winnersBySlot.map((w) => [w.slotNumber, w.winnerId]))).toEqual(
      new Map([
        [2, "p4"],
        [3, "p5"],
      ]),
    );
  });

  it("ignores a resolution naming a player not in the tied match", () => {
    const advanced = advancePlayers(quarterfinalsWithTiedSlot1());
    applyManualResolutions(advanced, [{ slotNumber: 1, winnerId: "intruder" }]);
    expect(advanced.tiedMatches.map((m) => m.slotNumber)).toEqual([1]);
    expect(advanced.winnersBySlot.map((w) => w.slotNumber)).toEqual([2, 3, 4]);
  });

  it("no-ops on malformed / empty resolution payloads", () => {
    const advanced = advancePlayers(quarterfinalsWithTiedSlot1());
    applyManualResolutions(advanced, null);
    applyManualResolutions(advanced, "garbage");
    applyManualResolutions(advanced, []);
    expect(advanced.winnersBySlot.map((w) => w.slotNumber)).toEqual([2, 3, 4]);
    expect(advanced.tiedMatches).toHaveLength(1);
  });
});

// ─── Winner→slot attribution (KNOCKOUT_TEAM) ────────────
//
// Same mechanism as the individual bracket: advanceTeams pushes winners
// only for decisive matches; applyManualTeamResolutions appends the
// arbiter-picked winners at the END of `winners`. The team route zipped
// winners[i] with matchResults[i].slotNumber positionally, misattributing
// every winner after a manually resolved tie.

/** 8-team round of 4 matches; slot 1 tied 2-2 on boards, slots 2-4 decisive. */
function teamQuarterfinalsWithTiedSlot1(): KoTeamMatchResult[] {
  return [
    { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t8", homeScore: 2, awayScore: 2 },
    { slotNumber: 2, homeTeamId: "t4", awayTeamId: "t5", homeScore: 3, awayScore: 1 },
    { slotNumber: 3, homeTeamId: "t3", awayTeamId: "t6", homeScore: 2.5, awayScore: 1.5 },
    { slotNumber: 4, homeTeamId: "t2", awayTeamId: "t7", homeScore: 1, awayScore: 3 },
  ];
}

describe("advanceTeams winnersBySlot", () => {
  it("attributes each decisive team winner to its bracket slot", () => {
    const advanced = advanceTeams(teamQuarterfinalsWithTiedSlot1());
    expect(advanced.winnersBySlot).toEqual([
      { slotNumber: 2, winnerId: "t4" },
      { slotNumber: 3, winnerId: "t3" },
      { slotNumber: 4, winnerId: "t7" },
    ]);
    expect(advanced.tiedMatches.map((m) => m.slotNumber)).toEqual([1]);
  });

  it("attributes armageddon draw-odds team winner to the correct slot", () => {
    const results: KoTeamMatchResult[] = [
      { slotNumber: 2, homeTeamId: "h", awayTeamId: "a", homeScore: 0.5, awayScore: 0.5 },
    ];
    const advanced = advanceTeams(results, { armageddon: true });
    expect(advanced.winnersBySlot).toEqual([{ slotNumber: 2, winnerId: "a" }]);
  });
});

describe("applyManualTeamResolutions winner→slot attribution", () => {
  it("resolved tied team match is attributed to ITS slot, not appended past later slots", () => {
    const matchResults = teamQuarterfinalsWithTiedSlot1();
    const advanced = advanceTeams(matchResults);
    applyManualTeamResolutions(advanced, [{ slotNumber: 1, winnerId: "t1" }]);

    expect(advanced.tiedMatches).toEqual([]);

    const bySlot = new Map(
      advanced.winnersBySlot.map((w) => [w.slotNumber, w.winnerId]),
    );
    expect(bySlot.get(1)).toBe("t1");
    expect(bySlot.get(2)).toBe("t4");
    expect(bySlot.get(3)).toBe("t3");
    expect(bySlot.get(4)).toBe("t7");
    expect(advanced.winnersBySlot).toHaveLength(4);

    // Documents the bug: the flat winners array appends the resolved team
    // LAST, so the old positional zip advanced t4 into slot 1's bracket
    // path, t3 into slot 2's, t7 into slot 3's, and t1 into slot 4's.
    expect(advanced.winners).toEqual(["t4", "t3", "t7", "t1"]);
    const positionalZip = matchResults.map((m, i) => ({
      slotNumber: m.slotNumber,
      winnerId: advanced.winners[i],
    }));
    expect(positionalZip).not.toEqual(
      [...advanced.winnersBySlot].sort((a, b) => a.slotNumber - b.slotNumber),
    );
  });

  it("resolving in favor of the away team attributes correctly", () => {
    const advanced = advanceTeams(teamQuarterfinalsWithTiedSlot1());
    applyManualTeamResolutions(advanced, [{ slotNumber: 1, winnerId: "t8" }]);
    const bySlot = new Map(
      advanced.winnersBySlot.map((w) => [w.slotNumber, w.winnerId]),
    );
    expect(bySlot.get(1)).toBe("t8");
    expect(advanced.losers).toContain("t1");
  });

  it("leaves unresolved tied team matches out of winnersBySlot", () => {
    const matchResults: KoTeamMatchResult[] = [
      { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 2, awayScore: 2 },
      { slotNumber: 2, homeTeamId: "t3", awayTeamId: "t4", homeScore: 2, awayScore: 2 },
      { slotNumber: 3, homeTeamId: "t5", awayTeamId: "t6", homeScore: 4, awayScore: 0 },
    ];
    const advanced = advanceTeams(matchResults);
    applyManualTeamResolutions(advanced, [{ slotNumber: 2, winnerId: "t4" }]);

    expect(advanced.tiedMatches.map((m) => m.slotNumber)).toEqual([1]);
    expect(new Map(advanced.winnersBySlot.map((w) => [w.slotNumber, w.winnerId]))).toEqual(
      new Map([
        [2, "t4"],
        [3, "t5"],
      ]),
    );
  });

  it("ignores a resolution naming a team not in the tied match", () => {
    const advanced = advanceTeams(teamQuarterfinalsWithTiedSlot1());
    applyManualTeamResolutions(advanced, [{ slotNumber: 1, winnerId: "intruder" }]);
    expect(advanced.tiedMatches.map((m) => m.slotNumber)).toEqual([1]);
    expect(advanced.winnersBySlot.map((w) => w.slotNumber)).toEqual([2, 3, 4]);
  });
});
