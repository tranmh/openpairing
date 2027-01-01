/**
 * The prize list's ranking (final review finding 17).
 *
 * A pipeline — e.g. a Swiss qualifier with a knockout stage appended by a
 * mid-event conversion (docs/plans/arbiter-flexibility.md, Phase 3) — awarded
 * its prizes from the FIRST stage's table: the qualifier winner took the first
 * prize, not the bracket winner. Now:
 *
 * - once the last stage is decided, the prizes follow the pipeline's combined
 *   final ranking (`loadFinalRanking`, src/lib/stages/final-ranking.ts);
 * - before that, the current stage's table (the latest score stage with a
 *   completed round, scoped like the stage reports) with a "preliminary —
 *   stage X" note;
 * - a single-stage tournament reads exactly as before (no stage query, the
 *   whole tournament's standings).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
  prizeConfig: { findMany: vi.fn() },
  categoryConfig: { findMany: vi.fn() },
  tournament: { findUnique: vi.fn() },
  stage: { findMany: vi.fn(), findFirst: vi.fn() },
  stageSlot: { findMany: vi.fn() },
  stageGroup: { findMany: vi.fn(), count: vi.fn() },
  player: { findMany: vi.fn() },
  team: { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db }));

const calc = vi.hoisted(() => ({
  calculateStandings: vi.fn(),
  calculateTeamStandings: vi.fn(),
  loadFinalRanking: vi.fn(),
}));
vi.mock("@/lib/tiebreak/calculator", () => ({ calculateStandings: calc.calculateStandings }));
vi.mock("@/lib/tiebreak/team-calculator", () => ({ calculateTeamStandings: calc.calculateTeamStandings }));
vi.mock("@/lib/stages/final-ranking", () => ({ loadFinalRanking: calc.loadFinalRanking }));
const ko = vi.hoisted(() => ({ calculateKoStandings: vi.fn(), calculateTeamKoStandings: vi.fn() }));
vi.mock("@/lib/knockout/ko-calculator", () => ko);

import { loadPrizeList } from "../prize-list";

const INFO = { name: "Spring Open", type: "SWISS" as const, dateFrom: null, dateTo: null, location: null };
const PRIZES = [
  { place: 1, amount: 100 },
  { place: 2, amount: 50 },
];
const OPTS = { prizeCurrency: "EUR", prizeSplitMethod: "NO_SPLIT" };

const round = (roundNumber: number, stageId: string, status = "COMPLETED") => ({ roundNumber, stageId, status });

function standingsRow(playerId: string, name: string, rank: number, score: number, rating = 2000) {
  return { playerId, name, rank, score, rating, currentRating: rating, startingRank: rank, tiebreaks: [] };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.prizeConfig.findMany.mockResolvedValue(PRIZES);
  db.categoryConfig.findMany.mockResolvedValue([]);
  db.stage.findMany.mockResolvedValue([]);
  db.stageSlot.findMany.mockResolvedValue([]);
  db.stageGroup.findMany.mockResolvedValue([]);
  db.stageGroup.count.mockResolvedValue(0);
});

describe("single-stage tournament: unchanged", () => {
  test("the whole tournament's standings, no stage scope, no note", async () => {
    calc.calculateStandings.mockResolvedValue({
      rows: [standingsRow("p1", "Anna", 1, 4), standingsRow("p2", "Bernd", 2, 3)],
    });
    const list = await loadPrizeList("t1", INFO, {
      ...OPTS,
      rounds: [round(1, "s0"), round(2, "s0"), round(3, "s0", "PAIRED")],
    });
    expect(calc.calculateStandings).toHaveBeenCalledTimes(1);
    expect(calc.calculateStandings).toHaveBeenCalledWith("t1");
    expect(calc.loadFinalRanking).not.toHaveBeenCalled();
    expect(list.basis).toEqual({ kind: "tournament" });
    expect(list.header).toEqual(INFO);
    expect(list.entries.map((e) => [e.place, e.name, e.score, e.amount])).toEqual([
      [1, "Anna", 4, 100],
      [2, "Bernd", 3, 50],
    ]);
  });

  test("no prize configured: an empty list without any standings query", async () => {
    db.prizeConfig.findMany.mockResolvedValue([]);
    const list = await loadPrizeList("t1", INFO, { ...OPTS, rounds: [round(1, "s0"), round(2, "s1")] });
    expect(list.entries).toEqual([]);
    expect(calc.calculateStandings).not.toHaveBeenCalled();
    expect(calc.loadFinalRanking).not.toHaveBeenCalled();
  });
});

describe("single-stage knockout: the bracket awards (F-B6)", () => {
  const koEntries = (entries: [string, number][]) => ({
    entries: entries.map(([playerId, rank]) => ({ playerId, rank, playerName: playerId, eliminatedInRound: null })),
    isComplete: true,
  });

  test("KNOCKOUT (all three configurations read the same knockout standings): the champion takes the first prize", async () => {
    // The runner-up scored more points (a tied final won on the tiebreak game).
    calc.calculateStandings.mockResolvedValue({
      rows: [standingsRow("p2", "Bernd", 1, 4), standingsRow("p1", "Anna", 2, 3.5), standingsRow("p3", "Carl", 3, 2)],
    });
    ko.calculateKoStandings.mockResolvedValue(koEntries([["p1", 1], ["p2", 2], ["p3", 3]]));
    const list = await loadPrizeList("t1", { ...INFO, type: "KNOCKOUT" }, { ...OPTS, rounds: [round(1, "s0"), round(2, "s0")] });
    expect(ko.calculateKoStandings).toHaveBeenCalledWith("t1", {});
    expect(list.basis).toEqual({ kind: "tournament" });
    // A bracket decides places, not points: no score printed.
    expect(list.entries.map((e) => [e.place, e.name, e.score, e.amount])).toEqual([
      [1, "Anna", null, 100],
      [2, "Bernd", null, 50],
    ]);
  });

  test("KNOCKOUT_TEAM: the teams by their bracket rank", async () => {
    calc.calculateTeamStandings.mockResolvedValue({
      rows: [
        { teamId: "T2", name: "SV Ost", rank: 1, matchPoints: 4, gamePoints: 9, averageRating: 1900 },
        { teamId: "T1", name: "SK Nord", rank: 2, matchPoints: 4, gamePoints: 8, averageRating: 2000 },
      ],
    });
    ko.calculateTeamKoStandings.mockResolvedValue(koEntries([["T1", 1], ["T2", 2]]));
    const list = await loadPrizeList("t1", { ...INFO, type: "KNOCKOUT_TEAM" }, { ...OPTS, rounds: [round(1, "s0")] });
    expect(calc.calculateStandings).not.toHaveBeenCalled();
    expect(list.entries.map((e) => [e.place, e.name, e.score, e.amount])).toEqual([
      [1, "SK Nord", null, 100],
      [2, "SV Ost", null, 50],
    ]);
  });

  test("a score system reads no bracket", async () => {
    calc.calculateStandings.mockResolvedValue({ rows: [standingsRow("p1", "Anna", 1, 4)] });
    await loadPrizeList("t1", INFO, { ...OPTS, rounds: [round(1, "s0")] });
    expect(ko.calculateKoStandings).not.toHaveBeenCalled();
    expect(ko.calculateTeamKoStandings).not.toHaveBeenCalled();
  });
});

describe("Swiss → knockout (a knockout stage appended by a conversion)", () => {
  const STAGES = [
    { id: "s0", index: 0, name: "Swiss", pairingSystem: "SWISS" },
    { id: "s1", index: 1, name: "Knockout", pairingSystem: "KNOCKOUT" },
  ];
  const ROUNDS = [round(1, "s0"), round(2, "s0"), round(3, "s0"), round(4, "s1"), round(5, "s1")];
  const TOURNAMENT = { id: "t1", type: "SWISS", sortingDisplay: "NATIONAL_RATING" };

  beforeEach(() => {
    db.tournament.findUnique.mockResolvedValue(TOURNAMENT);
    db.stage.findMany.mockResolvedValue(STAGES);
  });

  test("bracket decided: the final ranking awards the bracket winner, not the qualifier winner", async () => {
    db.stage.findMany.mockResolvedValue(STAGES.map((s) => ({ ...s, status: "COMPLETED" })));
    calc.loadFinalRanking.mockResolvedValue({
      status: "FINAL",
      kind: "individual",
      stages: STAGES.map((s) => ({ ...s, status: "COMPLETED", isPlayoff: false })),
      entries: [
        // The qualifier's 3rd won the bracket; the qualifier winner lost the final.
        { entrantId: "p3", rank: 1, score: 0, exitStageSystem: "KNOCKOUT", exitStageName: "Knockout" },
        { entrantId: "p1", rank: 2, score: 0, exitStageSystem: "KNOCKOUT", exitStageName: "Knockout" },
        { entrantId: "p5", rank: 3, score: 2, exitStageSystem: "SWISS", exitStageName: "Swiss" },
      ],
    });
    db.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", ratingNational: 2100, ratingInternational: 2150 },
      { id: "p3", name: "Gerd", ratingNational: 1950, ratingInternational: 1980 },
      { id: "p5", name: "Emil", ratingNational: 1700, ratingInternational: 1720 },
    ]);

    const list = await loadPrizeList("t1", INFO, { ...OPTS, rounds: ROUNDS });

    expect(calc.loadFinalRanking).toHaveBeenCalledWith(TOURNAMENT);
    expect(calc.calculateStandings).not.toHaveBeenCalled();
    expect(list.basis).toEqual({ kind: "final", stageCount: 2 });
    expect(list.header).toEqual(INFO);
    expect(list.entries.map((e) => [e.place, e.name, e.amount])).toEqual([
      [1, "Gerd", 100],
      [2, "Anna", 50],
    ]);
    // A bracket has no score to print; the rating follows sortingDisplay.
    expect(list.entries[0]).toMatchObject({ score: null, rating: 1950, currency: "EUR" });
  });

  test("bracket still running: the qualifier's table as of its last round, preliminary", async () => {
    db.stage.findMany.mockResolvedValue(STAGES.map((s, i) => ({ ...s, status: i === 0 ? "COMPLETED" : "ACTIVE" })));
    calc.loadFinalRanking.mockResolvedValue({
      status: "PARTIAL",
      kind: "individual",
      stages: STAGES.map((s, i) => ({ ...s, status: i === 0 ? "COMPLETED" : "ACTIVE", isPlayoff: false })),
      entries: [],
    });
    calc.calculateStandings.mockResolvedValue({
      rows: [standingsRow("p1", "Anna", 1, 3), standingsRow("p3", "Gerd", 2, 2)],
    });

    const list = await loadPrizeList("t1", INFO, { ...OPTS, rounds: [...ROUNDS.slice(0, 4), round(5, "s1", "PAIRED")] });

    // Stage 0 needs no roster scope; its round cap is its last completed round.
    expect(calc.calculateStandings).toHaveBeenCalledWith("t1", 3);
    expect(list.basis).toEqual({ kind: "preliminary", stageName: "Swiss", finalStageName: "Knockout" });
    expect(list.header.name).toBe("Spring Open — Swiss");
    expect(list.entries.map((e) => [e.place, e.name, e.amount])).toEqual([
      [1, "Anna", 100],
      [2, "Gerd", 50],
    ]);
  });
});

describe("team pipeline (Swiss team → team knockout)", () => {
  const STAGES = [
    { id: "s0", index: 0, name: "Vorrunde", pairingSystem: "SWISS_TEAM" },
    { id: "s1", index: 1, name: "Finalrunde", pairingSystem: "KNOCKOUT_TEAM" },
  ];
  const ROUNDS = [round(1, "s0"), round(2, "s0"), round(3, "s1")];
  const TOURNAMENT = { id: "t1", type: "SWISS_TEAM", sortingDisplay: "NATIONAL_RATING" };
  const TEAM_INFO = { ...INFO, type: "SWISS_TEAM" as const };

  beforeEach(() => {
    db.tournament.findUnique.mockResolvedValue(TOURNAMENT);
    db.stage.findMany.mockResolvedValue(STAGES);
  });

  test("decided: teams are awarded by the final ranking", async () => {
    db.stage.findMany.mockResolvedValue(STAGES.map((s) => ({ ...s, status: "COMPLETED" })));
    calc.loadFinalRanking.mockResolvedValue({
      status: "FINAL",
      kind: "team",
      stages: STAGES.map((s) => ({ ...s, status: "COMPLETED", isPlayoff: false })),
      entries: [
        { entrantId: "T2", rank: 1, score: 0, exitStageSystem: "KNOCKOUT_TEAM" },
        { entrantId: "T1", rank: 2, score: 0, exitStageSystem: "KNOCKOUT_TEAM" },
      ],
    });
    db.team.findMany.mockResolvedValue([
      { id: "T1", name: "SK Nord" },
      { id: "T2", name: "SV Ost" },
    ]);

    const list = await loadPrizeList("t1", TEAM_INFO, { ...OPTS, rounds: ROUNDS });

    expect(db.player.findMany).not.toHaveBeenCalled();
    expect(list.basis).toEqual({ kind: "final", stageCount: 2 });
    expect(list.entries.map((e) => [e.place, e.name, e.amount])).toEqual([
      [1, "SV Ost", 100],
      [2, "SK Nord", 50],
    ]);
  });

  test("not decided: the team table of the current score stage, preliminary", async () => {
    db.stage.findMany.mockResolvedValue(STAGES.map((s) => ({ ...s, status: "ACTIVE" })));
    calc.loadFinalRanking.mockResolvedValue({
      status: "PARTIAL",
      kind: "team",
      stages: STAGES.map((s) => ({ ...s, status: "ACTIVE", isPlayoff: false })),
      entries: [],
    });
    calc.calculateTeamStandings.mockResolvedValue({
      rows: [
        { teamId: "T1", name: "SK Nord", rank: 1, matchPoints: 4, gamePoints: 3, averageRating: 2050 },
        { teamId: "T2", name: "SV Ost", rank: 2, matchPoints: 2, gamePoints: 2, averageRating: 1900 },
      ],
    });

    const list = await loadPrizeList("t1", TEAM_INFO, { ...OPTS, rounds: [...ROUNDS.slice(0, 2), round(3, "s1", "PAIRED")] });

    expect(calc.calculateTeamStandings).toHaveBeenCalledWith("t1", 2);
    expect(calc.calculateStandings).not.toHaveBeenCalled();
    expect(list.basis).toEqual({ kind: "preliminary", stageName: "Vorrunde", finalStageName: "Finalrunde" });
    expect(list.entries.map((e) => [e.place, e.name, e.score, e.rating, e.amount])).toEqual([
      [1, "SK Nord", 4, 2050, 100],
      [2, "SV Ost", 2, 1900, 50],
    ]);
  });
});

/**
 * A ranking that comes from a grouped TERMINAL stage (review finding 3 of A12):
 * no later stage decides between the groups, so there are no overall places —
 * `loadFinalRanking` would interleave the groups by in-group rank. No place
 * prize is awarded automatically, also after completion: the list shows each
 * group's ranking and the note says the organiser assigns the prizes.
 */
describe("a grouped terminal stage: no place prize awarded automatically", () => {
  const GROUPS = [
    { id: "gB", stageId: "sG", index: 1, label: "Gruppe B" },
    { id: "gA", stageId: "sG", index: 0, label: "Gruppe A" },
  ];
  const SLOTS = [
    { playerId: "p1", teamId: null, groupId: "gA" },
    { playerId: "p2", teamId: null, groupId: "gB" },
    { playerId: "p3", teamId: null, groupId: "gA" },
    { playerId: "p4", teamId: null, groupId: "gB" },
  ];
  const scopeA = { stageId: "sG", entrantIds: ["p1", "p3"] };
  const scopeB = { stageId: "sG", entrantIds: ["p2", "p4"] };

  beforeEach(() => {
    db.stageGroup.findMany.mockImplementation(async (args: { where: { stageId: string } }) =>
      GROUPS.filter((g) => g.stageId === args.where.stageId).sort((a, b) => a.index - b.index),
    );
    db.stageGroup.count.mockImplementation(async (args: { where: { stageId: string } }) =>
      GROUPS.filter((g) => g.stageId === args.where.stageId).length,
    );
    db.stageSlot.findMany.mockImplementation(async (args: { where: { stageId: string } }) =>
      args.where.stageId === "sG" ? SLOTS : [],
    );
    calc.calculateStandings.mockImplementation(async (_id: string, _round: number, scope: { entrantIds: string[] }) => ({
      rows: scope.entrantIds.map((id, i) => standingsRow(id, id.toUpperCase(), i + 1, 3 - i)),
    }));
    // The interleaved ranking a FINAL loadFinalRanking would answer.
    calc.loadFinalRanking.mockResolvedValue({
      status: "FINAL",
      kind: "individual",
      stages: [],
      entries: ["p1", "p2", "p3", "p4"].map((entrantId, i) => ({ entrantId, rank: i + 1, score: 2, exitStageSystem: "ROUND_ROBIN" })),
    });
  });

  test("SWISS → grouped ROUND_ROBIN, decided: each group's final ranking, no prize", async () => {
    const stages = [
      { id: "s0", index: 0, name: "Vorrunde", pairingSystem: "SWISS", status: "COMPLETED" },
      { id: "sG", index: 1, name: "Finalgruppen", pairingSystem: "ROUND_ROBIN", status: "COMPLETED" },
    ];
    db.stage.findMany.mockResolvedValue(stages);
    db.tournament.findUnique.mockResolvedValue({ id: "t1", type: "SWISS", sortingDisplay: "NATIONAL_RATING" });

    const list = await loadPrizeList("t1", INFO, {
      ...OPTS,
      rounds: [round(1, "s0"), round(2, "s0"), round(3, "sG"), round(4, "sG")],
    });

    expect(list.basis).toEqual({ kind: "grouped", decided: true });
    expect(list.entries).toEqual([]);
    expect(list.header.name).toBe("Spring Open — Finalgruppen");
    expect(calc.calculateStandings.mock.calls).toEqual([
      ["t1", 4, scopeA],
      ["t1", 4, scopeB],
    ]);
    expect(list.groups?.map((g) => [g.label, g.rows.map((r) => [r.rank, r.name])])).toEqual([
      ["Gruppe A", [[1, "P1"], [2, "P3"]]],
      ["Gruppe B", [[1, "P2"], [2, "P4"]]],
    ]);
  });

  test("a single-stage grouped round robin, completed: each group's final ranking, no prize", async () => {
    db.stage.findMany.mockResolvedValue([
      { id: "sG", index: 0, name: "Hauptturnier", pairingSystem: "ROUND_ROBIN", status: "COMPLETED" },
    ]);
    db.tournament.findUnique.mockResolvedValue({ id: "t1", type: "ROUND_ROBIN", sortingDisplay: "NATIONAL_RATING" });

    const list = await loadPrizeList("t1", { ...INFO, type: "ROUND_ROBIN" }, {
      ...OPTS,
      rounds: [round(1, "sG"), round(2, "sG"), round(3, "sG")],
    });

    expect(list.basis).toEqual({ kind: "grouped", decided: true });
    expect(list.entries).toEqual([]);
    // The implicit stage's name adds nothing to the header.
    expect(list.header.name).toBe("Spring Open");
    expect(list.groups?.map((g) => g.label)).toEqual(["Gruppe A", "Gruppe B"]);
  });

  test("a single-stage grouped round robin still played: preliminary per group, no prize, no 'last stage decides' note", async () => {
    db.stage.findMany.mockResolvedValue([
      { id: "sG", index: 0, name: "Hauptturnier", pairingSystem: "ROUND_ROBIN", status: "ACTIVE" },
    ]);

    const list = await loadPrizeList("t1", { ...INFO, type: "ROUND_ROBIN" }, {
      ...OPTS,
      rounds: [round(1, "sG"), round(2, "sG", "PAIRED")],
    });

    expect(list.basis).toEqual({ kind: "grouped", decided: false });
    expect(list.entries).toEqual([]);
    expect(calc.calculateStandings.mock.calls).toEqual([
      ["t1", 1, scopeA],
      ["t1", 1, scopeB],
    ]);
  });

  test("GROUPS_TO_KO with the knockout decided: the final ranking awards, as for any decided pipeline", async () => {
    db.stage.findMany.mockResolvedValue([
      { id: "sG", index: 0, name: "Gruppenphase", pairingSystem: "ROUND_ROBIN", status: "COMPLETED" },
      { id: "sK", index: 1, name: "Finale", pairingSystem: "KNOCKOUT", status: "COMPLETED" },
    ]);
    const tournament = { id: "t1", type: "ROUND_ROBIN", sortingDisplay: "NATIONAL_RATING" };
    db.tournament.findUnique.mockResolvedValue(tournament);
    calc.loadFinalRanking.mockResolvedValue({
      status: "FINAL",
      kind: "individual",
      stages: [],
      entries: [
        { entrantId: "p2", rank: 1, score: 0, exitStageSystem: "KNOCKOUT" },
        { entrantId: "p1", rank: 2, score: 0, exitStageSystem: "KNOCKOUT" },
      ],
    });
    db.player.findMany.mockResolvedValue([
      { id: "p1", name: "Anna", ratingNational: 2100, ratingInternational: null },
      { id: "p2", name: "Bernd", ratingNational: 2000, ratingInternational: null },
    ]);

    const list = await loadPrizeList("t1", { ...INFO, type: "ROUND_ROBIN" }, {
      ...OPTS,
      rounds: [round(1, "sG"), round(2, "sG"), round(3, "sG"), round(4, "sK")],
    });

    expect(calc.loadFinalRanking).toHaveBeenCalledWith(tournament);
    expect(list.basis).toEqual({ kind: "final", stageCount: 2 });
    expect(list.groups).toBeUndefined();
    expect(list.entries.map((e) => [e.place, e.name, e.amount])).toEqual([
      [1, "Bernd", 100],
      [2, "Anna", 50],
    ]);
  });

  test("GROUPS_TO_KO with no completed round: no table yet (preliminaryNoTable)", async () => {
    db.stage.findMany.mockResolvedValue([
      { id: "sG", index: 0, name: "Gruppenphase", pairingSystem: "ROUND_ROBIN", status: "ACTIVE" },
      { id: "sK", index: 1, name: "Finale", pairingSystem: "KNOCKOUT", status: "PENDING" },
    ]);

    const list = await loadPrizeList("t1", { ...INFO, type: "ROUND_ROBIN" }, {
      ...OPTS,
      rounds: [round(1, "sG", "PAIRED")],
    });

    expect(list.basis).toEqual({ kind: "preliminary", stageName: null, finalStageName: "Finale" });
    expect(list.entries).toEqual([]);
    expect(calc.calculateStandings).not.toHaveBeenCalled();
  });
});

/**
 * Team tournaments award teams (review finding 6 of A12): a single-stage
 * SWISS_TEAM / RR_TEAM — and an ungrouped RR_TEAM pipeline still in stage 0,
 * which reads like a classic tournament — awarded from the INDIVIDUAL
 * standings. All three team types now award from the team standings
 * (KNOCKOUT_TEAM by its bracket, as before).
 */
describe("team tournaments award teams", () => {
  const TEAM_ROWS = {
    rows: [
      { teamId: "T1", name: "SK Nord", rank: 1, matchPoints: 6, gamePoints: 9, averageRating: 2050 },
      { teamId: "T2", name: "SV Ost", rank: 2, matchPoints: 4, gamePoints: 7, averageRating: 1900 },
    ],
  };

  beforeEach(() => {
    calc.calculateTeamStandings.mockResolvedValue(TEAM_ROWS);
    calc.calculateStandings.mockResolvedValue({ rows: [standingsRow("p1", "Anna", 1, 4), standingsRow("p2", "Bernd", 2, 3)] });
    ko.calculateTeamKoStandings.mockResolvedValue({
      entries: [
        { playerId: "T1", rank: 1, playerName: "T1", eliminatedInRound: null },
        { playerId: "T2", rank: 2, playerName: "T2", eliminatedInRound: null },
      ],
      isComplete: true,
    });
  });

  test.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const)("single-stage %s: the teams by the team standings", async (type) => {
    const list = await loadPrizeList("t1", { ...INFO, type }, { ...OPTS, rounds: [round(1, "s0"), round(2, "s0")] });
    expect(calc.calculateStandings).not.toHaveBeenCalled();
    expect(calc.calculateTeamStandings).toHaveBeenCalledWith("t1");
    expect(list.basis).toEqual({ kind: "tournament" });
    expect(list.entries.map((e) => [e.place, e.name, e.amount])).toEqual([
      [1, "SK Nord", 100],
      [2, "SV Ost", 50],
    ]);
  });

  test("SWISS_TEAM / RR_TEAM print the match points and the team's average rating", async () => {
    for (const type of ["SWISS_TEAM", "RR_TEAM"] as const) {
      const list = await loadPrizeList("t1", { ...INFO, type }, { ...OPTS, rounds: [round(1, "s0")] });
      expect(list.entries.map((e) => [e.name, e.score, e.rating])).toEqual([
        ["SK Nord", 6, 2050],
        ["SV Ost", 4, 1900],
      ]);
    }
  });

  test("an ungrouped RR_TEAM pipeline still in stage 0: the teams", async () => {
    db.stage.findMany.mockResolvedValue([
      { id: "s0", index: 0, name: "Vorrunde", pairingSystem: "RR_TEAM", status: "ACTIVE" },
      { id: "s1", index: 1, name: "Finale", pairingSystem: "KNOCKOUT_TEAM", status: "PENDING" },
    ]);
    const list = await loadPrizeList("t1", { ...INFO, type: "RR_TEAM" }, {
      ...OPTS,
      rounds: [round(1, "s0"), round(2, "s0", "PAIRED")],
    });
    expect(calc.calculateStandings).not.toHaveBeenCalled();
    expect(list.entries.map((e) => [e.place, e.name])).toEqual([
      [1, "SK Nord"],
      [2, "SV Ost"],
    ]);
  });
});
