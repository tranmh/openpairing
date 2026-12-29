import { describe, expect, it } from "vitest";
import { planSeasonRollover, type RolloverDivisionInput, type RolloverInput } from "../rollover";

const team = (id: string, club: string | null = null, n: number | null = null) => ({
  id,
  name: id,
  shortName: null,
  leagueClubId: club,
  clubTeamNumber: n,
});

/** A finished division whose table is its teams in the given order (ranks 1..n). */
function division(
  id: string,
  level: number,
  parent: string | null,
  teamIds: (string | ReturnType<typeof team>)[],
  slots: { up?: number; down?: number } = {},
  extra: Partial<RolloverDivisionInput> = {},
): RolloverDivisionInput {
  const teams = teamIds.map((t) => (typeof t === "string" ? team(t) : t));
  return {
    id,
    name: id.toUpperCase(),
    type: "RR_TEAM",
    status: "COMPLETED",
    leagueLevel: level,
    promotionSlots: slots.up ?? null,
    relegationSlots: slots.down ?? null,
    parentDivisionId: parent,
    teams,
    standings: teams.map((t, i) => ({ teamId: t.id, rank: i + 1 })),
    ...extra,
  };
}

const season = { id: "s", kind: "LEAGUE_SEASON", hasNextSeason: false };
const codes = (input: RolloverInput) => planSeasonRollover(input).refusals.map((r) => r.code);
const teamsOf = (plan: ReturnType<typeof planSeasonRollover>, id: string) =>
  plan.divisions.find((d) => d.sourceId === id)!.teams.map((t) => `${t.id}:${t.movement}`);

describe("planSeasonRollover", () => {
  const twoLevels = () => [
    division("ol", 1, null, ["a1", "a2", "a3", "a4"], { up: 1, down: 1 }),
    division("ll", 2, "ol", ["b1", "b2", "b3", "b4"], { up: 1, down: 1 }),
  ];

  it("moves the promoted team up, the relegated team down; the top champion and the bottom relegated leave", () => {
    const plan = planSeasonRollover({ season, divisions: twoLevels() });
    expect(plan.refusals).toEqual([]);
    expect(teamsOf(plan, "ol")).toEqual(["a2:STAYS", "a3:STAYS", "b1:PROMOTED"]);
    expect(teamsOf(plan, "ll")).toEqual(["b2:STAYS", "b3:STAYS", "a4:RELEGATED"]);
    expect(plan.leaving.map((t) => `${t.id}:${t.movement}`)).toEqual(["a1:LEAVES_UP", "b4:LEAVES_DOWN"]);
    expect(plan.divisions.map((d) => [d.sizeBefore, d.sizeAfter])).toEqual([[4, 3], [4, 3]]);
    expect(plan.divisions[1].parentSourceId).toBe("ol");
  });

  it("refuses a season that is not a league season, or was rolled over already", () => {
    expect(codes({ season: { ...season, kind: "STANDARD" }, divisions: twoLevels() })).toEqual(["NOT_A_SEASON"]);
    expect(codes({ season: { ...season, hasNextSeason: true }, divisions: twoLevels() })).toEqual(["ALREADY_ROLLED_OVER"]);
  });

  it("refuses a season without divisions (individual tournaments are none)", () => {
    const swiss = { ...division("x", 1, null, ["p1"]), type: "SWISS" };
    expect(codes({ season, divisions: [swiss] })).toEqual(["NO_DIVISIONS"]);
  });

  it("refuses an unfinished division", () => {
    const divisions = twoLevels();
    divisions[1] = { ...divisions[1], status: "IN_PROGRESS" };
    const plan = planSeasonRollover({ season, divisions });
    expect(plan.refusals).toEqual([{ code: "DIVISION_NOT_FINISHED", params: { division: "LL" }, divisionId: "ll" }]);
  });

  it("refuses a shared rank across a zone border; the tied teams stay in the plan", () => {
    const divisions = twoLevels();
    divisions[1] = { ...divisions[1], standings: [{ teamId: "b1", rank: 1 }, { teamId: "b2", rank: 1 }, { teamId: "b3", rank: 3 }, { teamId: "b4", rank: 4 }] };
    const plan = planSeasonRollover({ season, divisions });
    expect(plan.refusals.map((r) => [r.code, r.params])).toEqual([["ZONE_UNDECIDED", { division: "LL", rank: 1 }]]);
    expect(teamsOf(plan, "ll")).toContain("b1:STAYS");
  });

  it("refuses more promoted teams than the division above relegates", () => {
    const divisions = [
      division("ol", 1, null, ["a1", "a2", "a3", "a4"], { down: 1 }),
      division("ll1", 2, "ol", ["b1", "b2"], { up: 1 }),
      division("ll2", 2, "ol", ["c1", "c2"], { up: 1 }),
    ];
    const plan = planSeasonRollover({ season, divisions });
    expect(plan.refusals).toEqual([
      // a4 is relegated into one of two divisions: the director chooses.
      expect.objectContaining({ code: "RELEGATION_TARGET_NEEDED" }),
      { code: "PROMOTION_EXCEEDS_RELEGATION", params: { division: "OL", promoted: 2, places: 1 }, divisionId: "ol" },
    ]);
  });

  it("several divisions below: the relegated team's target must be chosen among them", () => {
    const divisions = [
      division("ol", 1, null, ["a1", "a2", "a3"], { down: 1 }),
      division("ll1", 2, "ol", ["b1", "b2"], { up: 1 }),
      division("ll2", 2, "ol", ["c1", "c2"]),
      division("other", 2, null, ["d1"]),
    ];
    expect(planSeasonRollover({ season, divisions }).refusals).toEqual([
      {
        code: "RELEGATION_TARGET_NEEDED",
        params: { division: "OL", team: "a3", choices: "LL1, LL2" },
        divisionId: "ol",
        teamId: "a3",
        choices: [
          { id: "ll1", name: "LL1" },
          { id: "ll2", name: "LL2" },
        ],
      },
    ]);
    const chosen = planSeasonRollover({ season, divisions, relegationTargets: { a3: "ll2" } });
    expect(chosen.refusals).toEqual([]);
    expect(teamsOf(chosen, "ll2")).toEqual(["c1:STAYS", "c2:STAYS", "a3:RELEGATED"]);
    expect(planSeasonRollover({ season, divisions, relegationTargets: { a3: "other" } }).refusals.map((r) => r.code)).toEqual([
      "RELEGATION_TARGET_INVALID",
    ]);
  });

  it("a club's team II in a promotion place below its team I: the place passes to the next team (explained)", () => {
    const divisions = [
      division("ol", 1, null, [team("w1", "wernau", 1), "a2", "a3"], { down: 1 }),
      division("ll", 2, "ol", [team("w2", "wernau", 2), "b2", "b3"], { up: 1 }),
    ];
    const plan = planSeasonRollover({ season, divisions });
    expect(plan.refusals).toEqual([]);
    expect(teamsOf(plan, "ol")).toEqual(["w1:STAYS", "a2:STAYS", "b2:PROMOTED"]);
    expect(teamsOf(plan, "ll")).toEqual(["w2:STAYS", "b3:STAYS", "a3:RELEGATED"]);
    expect(plan.substitutions).toEqual([
      {
        divisionId: "ll",
        division: "LL",
        teamId: "w2",
        team: "w2",
        reason: "CLUB_TEAM",
        other: "w1",
        target: "OL",
        substituteId: "b2",
        substitute: "b2",
      },
    ]);
  });

  it("the director can waive a promotion (declinedPromotions): the next team comes up, also out of the top division", () => {
    const plan = planSeasonRollover({ season, divisions: twoLevels(), declinedPromotions: ["b1", "a1"] });
    expect(plan.refusals).toEqual([]);
    expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a3:STAYS", "b2:PROMOTED"]);
    expect(plan.leaving.map((t) => `${t.id}:${t.movement}`)).toEqual(["a2:LEAVES_UP", "b4:LEAVES_DOWN"]);
    expect(plan.substitutions.map((s) => [s.teamId, s.reason, s.substituteId])).toEqual([
      ["a1", "DECLINED", "a2"],
      ["b1", "DECLINED", "b2"],
    ]);
  });

  it("a substitute never comes from the relegation zone; with none left the place stays free", () => {
    const divisions = [
      division("ol", 1, null, ["a1", "a2", "a3"], { down: 1 }),
      division("ll", 2, "ol", ["b1", "b2", "b3"], { up: 1, down: 2 }),
    ];
    const plan = planSeasonRollover({ season, divisions, declinedPromotions: ["b1"] });
    expect(plan.refusals).toEqual([]);
    expect(plan.substitutions.map((s) => [s.teamId, s.substituteId])).toEqual([["b1", null]]);
    expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a2:STAYS"]);
  });

  it("passes over a further club conflict and records it; a substitute sharing its rank is undecided", () => {
    const divisions = [
      division("ol", 1, null, [team("w1", "wernau", 1), team("x1", "xclub", 1), "a3", "a4"], { down: 2 }),
      division("ll", 2, "ol", [team("w2", "wernau", 2), team("x2", "xclub", 2), "b3", "b4"], { up: 1 }),
    ];
    const plan = planSeasonRollover({ season, divisions });
    expect(plan.refusals).toEqual([]);
    expect(plan.substitutions).toEqual([
      expect.objectContaining({ teamId: "w2", passedOver: ["x2"], substituteId: "b3" }),
    ]);
    const tied = [...divisions];
    tied[1] = { ...tied[1], standings: [{ teamId: "w2", rank: 1 }, { teamId: "x2", rank: 2 }, { teamId: "b3", rank: 3 }, { teamId: "b4", rank: 3 }] };
    expect(planSeasonRollover({ season, divisions: tied }).refusals).toEqual([
      {
        code: "ZONE_UNDECIDED",
        params: { division: "LL", rank: 3 },
        divisionId: "ll",
        choices: [
          { id: "b3", name: "b3" },
          { id: "b4", name: "b4" },
        ],
      },
    ]);
  });

  it("team I relegated into team II's division while team II comes up: a swap, allowed with a notice", () => {
    const divisions = [
      division("ol", 1, null, ["a1", "a2", team("w1", "wernau", 1)], { down: 1 }),
      division("ll", 2, "ol", [team("w2", "wernau", 2), "b2", "b3"], { up: 1 }),
    ];
    const plan = planSeasonRollover({ season, divisions });
    expect(plan.refusals).toEqual([]);
    expect(plan.substitutions).toEqual([]);
    expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "w2:PROMOTED"]);
    expect(teamsOf(plan, "ll")).toEqual(["b2:STAYS", "b3:STAYS", "w1:RELEGATED"]);
    expect(plan.notices).toEqual([{ code: "CLUB_TEAMS_SWAP", params: { up: "w2", down: "w1", upper: "OL", lower: "LL" } }]);
  });

  it("team I relegated into a division where team II stays is still for the director to decide", () => {
    const divisions = [
      division("ol", 1, null, ["a1", "a2", team("w1", "wernau", 1)], { down: 1 }),
      division("ll", 2, "ol", ["b1", team("w2", "wernau", 2), "b3"], { up: 1 }),
    ];
    expect(planSeasonRollover({ season, divisions }).refusals).toEqual([
      { code: "CLUB_TEAMS_SAME_DIVISION", params: { division: "LL", team: "w1", other: "w2" }, divisionId: "ll" },
    ]);
  });

  it("counts the place a team leaving up out of the top division frees (finding 1)", () => {
    // The top division promotes 1 (it leaves the season) and relegates 1; the
    // division below sends up 2: the size stays 4, so nothing is refused.
    const divisions = [
      division("ol", 1, null, ["a1", "a2", "a3", "a4"], { up: 1, down: 1 }),
      division("ll", 2, "ol", ["b1", "b2", "b3", "b4"], { up: 2 }),
    ];
    const plan = planSeasonRollover({ season, divisions });
    expect(plan.refusals).toEqual([]);
    expect(plan.divisions.map((d) => [d.sizeBefore, d.sizeAfter])).toEqual([[4, 4], [4, 3]]);
    // Three up into a division freeing two places: refused, with the free places.
    const three = [divisions[0], { ...divisions[1], promotionSlots: 3 }];
    expect(planSeasonRollover({ season, divisions: three }).refusals).toEqual([
      { code: "PROMOTION_EXCEEDS_RELEGATION", params: { division: "OL", promoted: 3, places: 2 }, divisionId: "ol" },
    ]);
  });

  it("two teams of a club that both stay are no conflict", () => {
    const divisions = [division("ll", 1, null, [team("w1", "wernau", 1), team("w2", "wernau", 2), "b3"])];
    expect(planSeasonRollover({ season, divisions }).refusals).toEqual([]);
  });

  it("a withdrawn team is relegated in addition to the relegation places (SVW WTO § 11 (3) S. 1-2)", () => {
    const divisions = twoLevels();
    divisions[0] = { ...divisions[0], standings: divisions[0].standings.map((r) => (r.teamId === "a2" ? { ...r, withdrawn: true } : r)) };
    const plan = planSeasonRollover({ season, divisions });
    expect(plan.refusals).toEqual([]);
    // a4 takes the one relegation place; a2 goes down on top of it, LL plays with one more.
    expect(teamsOf(plan, "ol")).toEqual(["a3:STAYS", "b1:PROMOTED"]);
    expect(teamsOf(plan, "ll")).toEqual(["b2:STAYS", "b3:STAYS", "a2:RELEGATED", "a4:RELEGATED"]);
    expect(plan.divisions.find((d) => d.sourceId === "ll")).toMatchObject({ withdrawnIn: 1, relegationCount: 1, relegationNominal: 1 });
    expect(plan.notices).toContainEqual({ code: "WITHDRAWN_RELEGATED", params: { team: "a2", division: "OL", target: "LL" } });
  });

  it("a team knockout (a cup) has no zones: every team stays", () => {
    const cup = { ...division("cup", 3, null, ["k1", "k2"], { up: 1, down: 1 }), type: "KNOCKOUT_TEAM", standings: [] };
    const plan = planSeasonRollover({ season, divisions: [cup] });
    expect(plan.refusals).toEqual([]);
    expect(teamsOf(plan, "cup")).toEqual(["k1:STAYS", "k2:STAYS"]);
  });

  it("keeps the club link and the team number of every team", () => {
    const divisions = [division("ll", 1, null, [team("w2", "wernau", 2), "b2"], { up: 1 })];
    const plan = planSeasonRollover({ season, divisions });
    expect(plan.leaving[0]).toMatchObject({ id: "w2", leagueClubId: "wernau", clubTeamNumber: 2, movement: "LEAVES_UP", rank: 1 });
  });

  describe("play-off places and the target size (Phase 2b)", () => {
    /** A play-off division (a small table): its teams carry the names of the teams that play it. */
    const playoff = (order: string[], extra: Partial<RolloverDivisionInput> = {}) =>
      // Outside the division tree: no level, no relegation places (review finding 4).
      division("rel", 9, null, order, {}, { name: "Relegation", leagueLevel: null, ...extra });

    const withPlayoff = (order: string[], extra: Partial<RolloverDivisionInput> = {}) => [
      division("ol", 1, null, ["a1", "a2", "a3", "a4"], { up: 0, down: 1 }, { relegationPlayoff: true, playoffDivisionId: "rel" }),
      division("ll", 2, "ol", ["b1", "b2", "b3", "b4"], { up: 1, down: 0 }, { promotionPlayoff: true, playoffDivisionId: "rel" }),
      playoff(order, extra),
    ];

    it("the play-off division decides: its winner from below comes up, the loser from above goes down", () => {
      const plan = planSeasonRollover({ season, divisions: withPlayoff(["b2", "a3"]) });
      expect(plan.refusals).toEqual([]);
      expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "b1:PROMOTED", "b2:PROMOTED"]);
      expect(teamsOf(plan, "ll")).toEqual(["b3:STAYS", "b4:STAYS", "a3:RELEGATED", "a4:RELEGATED"]);
      expect(plan.playoffDivisions).toEqual([{ sourceId: "rel", name: "Relegation" }]);
      expect(plan.divisions.map((d) => d.sourceId)).toEqual(["ol", "ll"]);
      expect(plan.notices.filter((n) => n.code === "PLAYOFF_DECIDED").map((n) => [n.params.team, n.params.outcome])).toEqual([
        ["a3", "LOST"],
        ["b2", "WON"],
      ]);
    });

    it("the team from above wins the play-off: both stay", () => {
      const plan = planSeasonRollover({ season, divisions: withPlayoff(["a3", "b2"]) });
      expect(plan.refusals).toEqual([]);
      expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "a3:STAYS", "b1:PROMOTED"]);
      expect(teamsOf(plan, "ll")).toEqual(["b2:STAYS", "b3:STAYS", "b4:STAYS", "a4:RELEGATED"]);
    });

    it("no play-off division, one not finished, a team not in it, a shared first place: PLAYOFF_UNDECIDED", () => {
      const reason = (divisions: RolloverDivisionInput[]) =>
        planSeasonRollover({ season, divisions })
          .refusals.filter((r) => r.code === "PLAYOFF_UNDECIDED")
          .map((r) => `${r.params.team}:${r.params.reason}`);
      const none = withPlayoff(["b2", "a3"]).slice(0, 2).map((d) => ({ ...d, playoffDivisionId: null }));
      expect(reason(none)).toEqual(["a3:NONE", "b2:NONE"]);
      expect(reason(withPlayoff(["b2", "a3"], { status: "IN_PROGRESS" }))).toEqual(["a3:NOT_FINISHED", "b2:NOT_FINISHED"]);
      expect(reason(withPlayoff(["b2", "x"]))).toEqual(["a3:NOT_IN_PLAYOFF"]);
      const shared = withPlayoff(["b2", "a3"]);
      shared[2] = { ...shared[2], standings: [{ teamId: "b2", rank: 1 }, { teamId: "a3", rank: 1 }] };
      expect(reason(shared)).toEqual(["a3:NO_RESULT", "b2:NO_RESULT"]);
    });

    it("a play-off team is found by its club and number when the names differ", () => {
      const divisions = withPlayoff(["B-two", "a3"]);
      divisions[1] = { ...divisions[1], teams: divisions[1].teams.map((t) => (t.id === "b2" ? { ...t, leagueClubId: "c", clubTeamNumber: 2 } : t)) };
      divisions[2] = {
        ...divisions[2],
        teams: divisions[2].teams.map((t) => (t.id === "B-two" ? { ...t, leagueClubId: "c", clubTeamNumber: 2 } : t)),
      };
      const plan = planSeasonRollover({ season, divisions });
      expect(plan.refusals).toEqual([]);
      expect(teamsOf(plan, "ol")).toContain("b2:PROMOTED");
    });

    it("a regular division named as play-off division: PLAYOFF_DIVISION_IS_DIVISION (it would vanish from the next season)", () => {
      // LL (below OL) named as OL's play-off division; and a play-off table with a level of its own.
      const divisions = withPlayoff(["b2", "a3"]);
      divisions[0] = { ...divisions[0], playoffDivisionId: "ll" };
      const plan = planSeasonRollover({ season, divisions });
      expect(plan.refusals.filter((r) => r.code === "PLAYOFF_DIVISION_IS_DIVISION").map((r) => r.divisionId)).toEqual(["ll"]);
      expect(codes({ season, divisions: withPlayoff(["b2", "a3"], { leagueLevel: 3 }) })).toContain("PLAYOFF_DIVISION_IS_DIVISION");
      // A ↔ B: both named, both refused.
      const loop = [
        division("a", 1, null, ["a1", "a2"], {}, { playoffDivisionId: "b" }),
        division("b", 2, null, ["b1", "b2"], {}, { playoffDivisionId: "a" }),
      ];
      expect(planSeasonRollover({ season, divisions: loop }).refusals.filter((r) => r.code === "PLAYOFF_DIVISION_IS_DIVISION")).toHaveLength(2);
    });

    it("relegation is a minimum: a division above its target size relegates more teams from the bottom, explained", () => {
      // OL relegates 1 (a4); 2 come up from LL; target 3 → two more go down, from the bottom up.
      const divisions = [
        division("ol", 1, null, ["a1", "a2", "a3", "a4"], { up: 0, down: 1 }, { targetSize: 3 }),
        division("ll", 2, "ol", ["b1", "b2", "b3", "b4"], { up: 2, down: 0 }),
      ];
      const plan = planSeasonRollover({ season, divisions });
      expect(plan.refusals).toEqual([]);
      expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "b1:PROMOTED", "b2:PROMOTED"]);
      expect(plan.extraRelegations).toEqual([
        { divisionId: "ol", division: "OL", teamId: "a3", team: "a3", rank: 3, targetSize: 3 },
        { divisionId: "ol", division: "OL", teamId: "a2", team: "a2", rank: 2, targetSize: 3 },
      ]);
      expect(teamsOf(plan, "ll")).toEqual(["b3:STAYS", "b4:STAYS", "a2:RELEGATED", "a3:RELEGATED", "a4:RELEGATED"]);
    });

    it("the extra relegation cascades: the division below takes the team and keeps its own target", () => {
      const divisions = [
        division("ol", 1, null, ["a1", "a2", "a3"], { up: 0, down: 1 }, { targetSize: 2 }),
        division("ll", 2, "ol", ["b1", "b2", "b3"], { up: 1, down: 1 }, { targetSize: 3 }),
        division("kk", 3, "ll", ["c1", "c2", "c3"], { up: 1, down: 0 }),
      ];
      const plan = planSeasonRollover({ season, divisions });
      expect(plan.refusals).toEqual([]);
      // OL: a1, a2, b1 → one over 2: a2 down as well. LL: b2, c1, a2, a3 → one over 3: b2 down (its lowest staying team).
      expect(plan.extraRelegations.map((x) => `${x.division}:${x.team}`)).toEqual(["OL:a2", "LL:b2"]);
      expect(plan.divisions.map((d) => d.sizeAfter)).toEqual([2, 3, 4]);
    });

    it("a shared rank at the extra relegation place is undecided; a division below its target is a notice", () => {
      // OL: 4 + 2 promoted in = 6, target 4 → two go down: a4 and one of a2 / a3 (tied).
      const tied = division("ol", 1, null, ["a1", "a2", "a3", "a4"], { up: 0, down: 1 }, { targetSize: 4 });
      tied.standings = [{ teamId: "a1", rank: 1 }, { teamId: "a2", rank: 2 }, { teamId: "a3", rank: 2 }, { teamId: "a4", rank: 4 }];
      const divisions = [tied, division("ll", 2, "ol", ["b1", "b2", "b3", "b4"], { up: 2, down: 0 }, { targetSize: 6 })];
      const plan = planSeasonRollover({ season, divisions });
      expect(plan.refusals.map((r) => r.code)).toContain("ZONE_UNDECIDED");
      expect(plan.notices.find((n) => n.code === "BELOW_TARGET")?.params).toMatchObject({ division: "LL", target: 6 });
    });

    it("review finding 5: a relegated team whose target is still to choose counts as leaving and is never chosen again", () => {
      // OL relegates a4 into one of two divisions below (target to choose), takes b1 up: a1, a2, a3, b1 = 4 > 3 → a3 more.
      const divisions = [
        division("ol", 1, null, ["a1", "a2", "a3", "a4"], { up: 0, down: 1 }, { targetSize: 3 }),
        division("ll1", 2, "ol", ["b1", "b2", "b3"], { up: 1, down: 0 }),
        division("ll2", 2, "ol", ["c1", "c2", "c3"], { up: 0, down: 0 }),
      ];
      const plan = planSeasonRollover({ season, divisions });
      expect(plan.extraRelegations.map((x) => x.team)).toEqual(["a3"]);
      expect(plan.refusals.filter((r) => r.code === "RELEGATION_TARGET_NEEDED").map((r) => r.teamId)).toEqual(["a3", "a4"]);
      // Both targets chosen: the same single extra relegation, no refusal.
      const chosen = planSeasonRollover({ season, divisions, relegationTargets: { a4: "ll1", a3: "ll2" } });
      expect(chosen.refusals).toEqual([]);
      expect(chosen.extraRelegations.map((x) => x.team)).toEqual(["a3"]);
      expect(teamsOf(chosen, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "b1:PROMOTED"]);
    });

    it("review finding 6: a club team relegated beyond the places lifts its club's promotion block (the swap, not a conflict)", () => {
      // W II would come up into OL beside W I → blocked, y2 comes up instead; OL is then over its
      // target and W I (lowest staying) goes down as well — so W II may come up after all.
      const divisions = [
        division("ol", 1, null, ["x1", "x2", team("w1", "W", 1), "x4"], { up: 0, down: 1 }, { targetSize: 3 }),
        division("ll", 2, "ol", [team("w2", "W", 2), "y2", "y3"], { up: 1, down: 0 }),
      ];
      const plan = planSeasonRollover({ season, divisions });
      expect(plan.refusals).toEqual([]);
      expect(teamsOf(plan, "ol")).toEqual(["x1:STAYS", "x2:STAYS", "w2:PROMOTED"]);
      expect(plan.extraRelegations.map((x) => x.team)).toEqual(["w1"]);
      expect(plan.notices.map((n) => n.code)).toContain("CLUB_TEAMS_SWAP");
    });

    it("review finding 11: the bottom division above its target expels nobody: an ABOVE_TARGET notice", () => {
      const divisions = [
        division("ol", 1, null, ["a1", "a2", "a3", "a4"], { up: 0, down: 1 }),
        division("ll", 2, "ol", ["b1", "b2", "b3", "b4"], { up: 1, down: 0 }, { targetSize: 3 }),
      ];
      const plan = planSeasonRollover({ season, divisions });
      expect(plan.refusals).toEqual([]);
      expect(plan.leaving).toEqual([]);
      expect(plan.extraRelegations).toEqual([]);
      expect(plan.notices.find((n) => n.code === "ABOVE_TARGET")?.params).toEqual({ division: "LL", size: 4, target: 3 });
    });

    it("the promotion check counts against the target size", () => {
      // LL promotes 2 into an OL of 4 that frees only 1 place but may grow to 5.
      const divisions = [
        division("ol", 1, null, ["a1", "a2", "a3", "a4"], { up: 0, down: 1 }, { targetSize: 5 }),
        division("ll", 2, "ol", ["b1", "b2", "b3", "b4"], { up: 2, down: 0 }),
      ];
      expect(codes({ season, divisions })).toEqual([]);
      expect(codes({ season, divisions: [{ ...divisions[0], targetSize: null }, divisions[1]] })).toEqual(["PROMOTION_EXCEEDS_RELEGATION"]);
    });
  });

  describe("SVW WTO § 11 and § 7 (3) (league WTO port, phase 6)", () => {
    const withdraw = (d: RolloverDivisionInput, teamId: string, beforeStart = false): RolloverDivisionInput => ({
      ...d,
      standings: d.standings.map((r) => (r.teamId === teamId ? { ...r, withdrawn: true, ...(beforeStart ? { withdrawnBeforeStart: true } : {}) } : r)),
    });
    const leaving = (plan: ReturnType<typeof planSeasonRollover>) => plan.leaving.map((t) => `${t.id}:${t.movement}`);

    it("§ 11 (3): a withdrawn team of a division without relegation places goes down all the same", () => {
      const divisions = [
        withdraw(division("ol", 1, null, ["a1", "a2", "a3"], { up: 0, down: 0 }), "a1"),
        division("ll", 2, "ol", ["b1", "b2", "b3"], { up: 0, down: 0 }),
      ];
      const plan = planSeasonRollover({ season, divisions });
      expect(plan.refusals).toEqual([]);
      expect(teamsOf(plan, "ol")).toEqual(["a2:STAYS", "a3:STAYS"]);
      expect(teamsOf(plan, "ll")).toEqual(["b1:STAYS", "b2:STAYS", "b3:STAYS", "a1:RELEGATED"]);
    });

    it("§ 11 (3): a withdrawn team of the bottom division leaves the season downwards", () => {
      const divisions = [division("ol", 1, null, ["a1", "a2"], { up: 1, down: 0 }), withdraw(division("ll", 2, "ol", ["b1", "b2", "b3"], { up: 0, down: 0 }), "b3")];
      const plan = planSeasonRollover({ season, divisions: [{ ...divisions[0], promotionSlots: 0 }, divisions[1]] });
      expect(leaving(plan)).toEqual(["b3:LEAVES_DOWN"]);
      expect(plan.notices).toContainEqual({ code: "WITHDRAWN_LEAVES", params: { team: "b3", division: "LL" } });
    });

    it("§ 11 (3) S. 2: a withdrawn team arriving is not compensated by the target size — the division below plays with one more", () => {
      const divisions = [
        withdraw(division("ol", 1, null, ["a1", "a2", "a3", "a4"], { up: 0, down: 1 }), "a2"),
        division("ll", 2, "ol", ["b1", "b2", "b3", "b4"], { up: 0, down: 1 }, { targetSize: 4 }),
        division("kk", 3, "ll", ["c1", "c2"], { up: 0, down: 0 }),
      ];
      const plan = planSeasonRollover({ season, divisions });
      expect(plan.refusals).toEqual([]);
      // LL: 4 + a4 = 5 → one down (b4); a2 comes on top: 5 next season.
      expect(teamsOf(plan, "ll")).toEqual(["b1:STAYS", "b2:STAYS", "b3:STAYS", "a2:RELEGATED", "a4:RELEGATED"]);
      expect(plan.divisions.find((d) => d.sourceId === "ll")).toMatchObject({ sizeAfter: 5, relegationCount: 1, withdrawnIn: 1 });
    });

    it("§ 11 (3) S. 4: a team withdrawn before round 1 — the division relegates one team fewer", () => {
      const divisions = [
        withdraw(division("ol", 1, null, ["a1", "a2", "a3", "a4", "a5"], { up: 0, down: 2 }), "a5", true),
        division("ll", 2, "ol", ["b1", "b2", "b3"], { up: 0, down: 0 }),
      ];
      const plan = planSeasonRollover({ season, divisions });
      expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "a3:STAYS"]);
      expect(teamsOf(plan, "ll")).toEqual(["b1:STAYS", "b2:STAYS", "b3:STAYS", "a4:RELEGATED", "a5:RELEGATED"]);
      expect(plan.notices).toContainEqual({ code: "WITHDRAWN_BEFORE_START", params: { team: "a5", division: "OL" } });
      expect(plan.notices).toContainEqual({ code: "RELEGATION_REDUCED", params: { division: "OL", nominal: 2, count: 1 } });
    });

    describe("§ 11 (4): declined promotion", () => {
      const chain = () => [
        division("ol", 1, null, ["a1", "a2", "a3", "a4", "a5"], { up: 0, down: 2 }),
        division("ll", 2, "ol", ["b1", "b2", "b3", "b4", "b5"], { up: 1, down: 0 }),
      ];

      it("S. 1: the first non-promoted team moves up as Nachrücker", () => {
        const plan = planSeasonRollover({ season, divisions: chain(), declinedPromotions: ["b1"] });
        expect(plan.refusals).toEqual([]);
        expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "a3:STAYS", "b2:PROMOTED"]);
        expect(plan.reprieves).toEqual([]);
        expect(plan.substitutions.map((x) => [x.teamId, x.substituteId])).toEqual([["b1", "b2"]]);
      });

      it("S. 2: the Nachrücker declines too — the division above relegates one team fewer (its best relegated team stays)", () => {
        const plan = planSeasonRollover({ season, divisions: chain(), declinedPromotions: ["b1", "b2"] });
        expect(plan.refusals).toEqual([]);
        expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "a3:STAYS", "a4:STAYS"]);
        expect(teamsOf(plan, "ll")).toEqual(["b1:STAYS", "b2:STAYS", "b3:STAYS", "b4:STAYS", "b5:STAYS", "a5:RELEGATED"]);
        expect(plan.reprieves).toEqual([
          expect.objectContaining({ divisionId: "ol", teamId: "a4", declined: false, byTeamId: "b2", fromDivisionId: "ll" }),
        ]);
        expect(plan.substitutions[0]).toMatchObject({ teamId: "b1", substituteId: null, passedOver: ["b2"] });
        expect(plan.divisions[0]).toMatchObject({ relegationNominal: 2, relegationCount: 1 });
      });

      it("S. 3: the team kept up waives staying — it goes down, the second Nachrücker moves up", () => {
        const plan = planSeasonRollover({ season, divisions: chain(), declinedPromotions: ["b1", "b2"], declinedReprieves: ["a4"] });
        expect(plan.refusals).toEqual([]);
        expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "a3:STAYS", "b3:PROMOTED"]);
        expect(teamsOf(plan, "ll")).toEqual(["b1:STAYS", "b2:STAYS", "b4:STAYS", "b5:STAYS", "a4:RELEGATED", "a5:RELEGATED"]);
        expect(plan.reprieves).toEqual([expect.objectContaining({ teamId: "a4", declined: true, byTeamId: "b2" })]);
        expect(plan.substitutions[0]).toMatchObject({ teamId: "b1", substituteId: "b3" });
      });

      it("and on: the second Nachrücker declines as well — the next team of the zone above stays", () => {
        const plan = planSeasonRollover({ season, divisions: chain(), declinedPromotions: ["b1", "b2", "b3"], declinedReprieves: ["a4"] });
        expect(plan.refusals).toEqual([]);
        expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "a3:STAYS", "a5:STAYS"]);
        expect(plan.reprieves.map((r) => [r.teamId, r.declined, r.byTeamId])).toEqual([
          ["a4", true, "b2"],
          ["a5", false, "b3"],
        ]);
      });

      it("from the top division the reduction concerns a league outside the season", () => {
        const plan = planSeasonRollover({ season, divisions: [division("ol", 1, null, ["a1", "a2", "a3"], { up: 1 })], declinedPromotions: ["a1", "a2"] });
        expect(plan.refusals).toEqual([]);
        expect(plan.leaving).toEqual([]);
        expect(plan.reprieves).toEqual([expect.objectContaining({ divisionId: null, teamId: null, byTeamId: "a2" })]);
      });

      it("a target-size division above counts the place left free by itself", () => {
        const divisions = chain();
        divisions[0] = { ...divisions[0], targetSize: 5 };
        // OL: 5 + 0 promoted in = 5 → none down without the decline chain's help.
        const base = planSeasonRollover({ season, divisions });
        expect(base.divisions[0].relegationCount).toBe(1);
        const plan = planSeasonRollover({ season, divisions, declinedPromotions: ["b1", "b2"] });
        expect(plan.divisions[0].relegationCount).toBe(0);
        expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "a3:STAYS", "a4:STAYS", "a5:STAYS"]);
      });
    });

    describe("§ 11 (1), (2): relegation depends on the teams coming down", () => {
      // VL: target 4, nominal 2, at most 2; its champion leaves up; KL sends 2 up.
      const vl = (extra: Partial<RolloverDivisionInput> = {}) => [
        division("vl", 1, null, ["v1", "v2", "v3", "v4"], { up: 1, down: 2 }, { targetSize: 4, relegationMax: 2, ...extra }),
        division("kl", 2, "vl", ["k1", "k2", "k3", "k4"], { up: 2, down: 0 }),
      ];

      it("none from outside: fewer go down than the nominal places (S. 6)", () => {
        const plan = planSeasonRollover({ season, divisions: vl(), relegatedIn: { vl: 0 } });
        expect(plan.refusals).toEqual([]);
        expect(plan.divisions[0]).toMatchObject({ relegationNominal: 2, relegationCount: 1, sizeAfter: 4, externalIn: 0 });
        expect(plan.notices).toContainEqual({ code: "RELEGATION_REDUCED", params: { division: "VL", nominal: 2, count: 1 } });
      });

      it("one from outside: the nominal two go down", () => {
        const plan = planSeasonRollover({ season, divisions: vl(), relegatedIn: { vl: 1 } });
        expect(plan.divisions[0]).toMatchObject({ relegationCount: 2, sizeAfter: 4, externalIn: 1 });
        expect(teamsOf(plan, "vl")).toEqual(["v2:STAYS", "k1:PROMOTED", "k2:PROMOTED"]);
        expect(plan.notices).toContainEqual({ code: "EXTERNAL_IN", params: { division: "VL", count: 1 } });
      });

      it("three from outside: at most relegationMax go down, the division grows (S. 7)", () => {
        const plan = planSeasonRollover({ season, divisions: vl(), relegatedIn: { vl: 3 } });
        expect(plan.refusals).toEqual([]);
        expect(plan.divisions[0]).toMatchObject({ relegationCount: 2, relegationMax: 2, sizeAfter: 6 });
        expect(plan.notices).toContainEqual({ code: "RELEGATION_CAPPED", params: { division: "VL", max: 2, size: 6 } });
        // Without the ceiling the target decides alone (here: every team left goes down, 2 + 3 = 5).
        const open = planSeasonRollover({ season, divisions: vl({ relegationMax: null }), relegatedIn: { vl: 3 } });
        expect(open.divisions[0]).toMatchObject({ relegationCount: 3, sizeAfter: 5 });
      });

      it("a fixed count is capped by relegationMax as well; an unknown division is refused", () => {
        const divisions = [division("ol", 1, null, ["a1", "a2", "a3"], { down: 2 }, { relegationMax: 1 }), division("ll", 2, "ol", ["b1"])];
        expect(planSeasonRollover({ season, divisions }).divisions[0].relegationCount).toBe(1);
        expect(codes({ season, divisions, relegatedIn: { nope: 1 } })).toEqual(["RELEGATED_IN_INVALID"]);
      });
    });

    it("§ 7 (3): a joint team is not promoted unless the division allows it; the next team comes up", () => {
      const joint = { ...team("sg"), secondLeagueClubId: "club-2" };
      const divisions = [division("ol", 1, null, ["a1", "a2", "a3"], { down: 1 }), division("ll", 2, "ol", [joint, "b2", "b3"], { up: 1 })];
      const plan = planSeasonRollover({ season, divisions });
      expect(plan.refusals).toEqual([]);
      expect(teamsOf(plan, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "b2:PROMOTED"]);
      expect(plan.substitutions).toEqual([expect.objectContaining({ teamId: "sg", reason: "JOINT_TEAM", substituteId: "b2" })]);
      const allowed = planSeasonRollover({ season, divisions: [divisions[0], { ...divisions[1], jointTeamsPromote: true }] });
      expect(teamsOf(allowed, "ol")).toEqual(["a1:STAYS", "a2:STAYS", "sg:PROMOTED"]);
    });

    it("the director's placements override the proposal; an unknown team or division, or a team twice, is refused", () => {
      const plan = planSeasonRollover({
        season,
        divisions: twoLevels(),
        placements: [
          { teamId: "b3", divisionId: "ol" },
          { teamId: "a2", divisionId: null },
        ],
      });
      expect(plan.refusals).toEqual([]);
      expect(teamsOf(plan, "ol")).toEqual(["a3:STAYS", "b1:PROMOTED", "b3:PLACED"]);
      expect(plan.divisions[0].teams.find((t) => t.id === "b3")).toMatchObject({ proposedDivisionId: "ll", proposedMovement: "STAYS" });
      expect(leaving(plan)).toEqual(["a1:LEAVES_UP", "a2:NOT_ENTERED", "b4:LEAVES_DOWN"]);
      expect(plan.notices).toContainEqual({ code: "PLACED", params: { team: "b3", division: "LL", target: "OL" } });
      expect(plan.notices).toContainEqual({ code: "NOT_ENTERED", params: { team: "a2", division: "OL" } });
      expect(
        codes({
          season,
          divisions: twoLevels(),
          placements: [
            { teamId: "zz", divisionId: "ol" },
            { teamId: "b1", divisionId: "nope" },
            { teamId: "b2", divisionId: "ol" },
            { teamId: "b2", divisionId: "ll" },
          ],
        }),
      ).toEqual(["PLACEMENT_INVALID", "PLACEMENT_INVALID", "PLACEMENT_INVALID"]);
    });

    it("a placement settles a relegation target still to choose", () => {
      const divisions = [division("ol", 1, null, ["a1", "a2", "a3"], { down: 1 }), division("ll1", 2, "ol", ["b1"]), division("ll2", 2, "ol", ["c1"])];
      const plan = planSeasonRollover({ season, divisions, placements: [{ teamId: "a3", divisionId: "ll2" }] });
      expect(plan.refusals).toEqual([]);
      expect(teamsOf(plan, "ll2")).toEqual(["c1:STAYS", "a3:PLACED"]);
    });

    it("a tie across a border is decided in the review (tieDecisions) instead of refusing", () => {
      const divisions = twoLevels();
      divisions[1] = { ...divisions[1], standings: [{ teamId: "b1", rank: 1 }, { teamId: "b2", rank: 1 }, { teamId: "b3", rank: 3 }, { teamId: "b4", rank: 4 }] };
      const refused = planSeasonRollover({ season, divisions });
      expect(refused.refusals).toEqual([
        expect.objectContaining({ code: "ZONE_UNDECIDED", choices: [{ id: "b1", name: "b1" }, { id: "b2", name: "b2" }] }),
      ]);
      const plan = planSeasonRollover({ season, divisions, tieDecisions: { ll: ["b2"] } });
      expect(plan.refusals).toEqual([]);
      expect(teamsOf(plan, "ol")).toEqual(["a2:STAYS", "a3:STAYS", "b2:PROMOTED"]);
      expect(plan.notices).toContainEqual({ code: "TIE_DECIDED", params: { division: "LL", teams: "b2" } });
      expect(codes({ season, divisions, tieDecisions: { ll: ["a1"] } })).toContain("TIE_DECISION_INVALID");
    });
  });
});
