/**
 * Places 3 and 4 of a team knockout (KNOCKOUT_TEAM, D3.5,
 * docs/plans/arbiter-case-decisions.md) on every surface that ranks the
 * bracket: the standings (`calculateTeamKoStandings`: the arbiter standings,
 * the public standings page / standings.json and the kiosk table through
 * `loadBracketRanks`), the knockout progress report (`loadKnockoutProgressTable`)
 * and its Excel sheet (`buildKnockoutProgressWorkbook`), and the prize list
 * (`loadPrizeList`). Only the stored rounds are mocked; the bracket ranking,
 * the chain aggregation and the Armageddon rule run for real.
 *
 * The bracket, by hand (4 teams A–D, 2 boards, `koTotalRounds` 2):
 * - R1 semi-finals: A 2–0 D (slot 1), B 2–0 C (slot 2).
 * - R2 final: A 1½–½ B → A 1st, B 2nd.
 * - Third place, four variants:
 *   PLAYED   R3 THIRD_PLACE D 2–0 C                      → D 3rd, C 4th
 *   NONE     no third-place match                         → C and D share 3rd
 *   BLITZ    R3 C 1–1 D (C home), R4 BLITZ: C–D ½–1½, D–C 1–1
 *            (D 1½+1 = 2½, C ½+1 = 1½)                    → D 3rd, C 4th
 *   ARMAGEDDON R3 C 1–1 D, R4 ARMAGEDDON C (home, White) ½–½ D
 *            → a drawn Armageddon goes to Black: D 3rd, C 4th
 *   ARMAGEDDON_WON  same, C wins the Armageddon 1–0       → C 3rd, D 4th
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";

const db = vi.hoisted(() => ({
  tournament: { findUnique: vi.fn() },
  round: { findMany: vi.fn() },
  team: { findMany: vi.fn() },
  player: { findMany: vi.fn() },
  prizeConfig: { findMany: vi.fn() },
  categoryConfig: { findMany: vi.fn() },
  stage: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
  stageSlot: { findMany: vi.fn() },
  stageGroup: { findMany: vi.fn(), count: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db }));
const calculateTeamStandings = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tiebreak/team-calculator", () => ({ calculateTeamStandings }));
vi.mock("@/lib/tiebreak/calculator", () => ({ calculateStandings: vi.fn() }));

import { calculateTeamKoStandings } from "@/lib/knockout/ko-calculator";
import { loadBracketRanks } from "@/lib/standings/bracket-ranks";
import { loadKnockoutProgressTable } from "../knockout-progress-data";
import { formatKnockoutProgressCell } from "../knockout-progress";
import { buildKnockoutProgressWorkbook } from "@/lib/export/excel";
import { loadPrizeList } from "../prize-list";

// ─── The stored rounds ───────────────────────────────────

type Board = "WHITE_WIN" | "BLACK_WIN" | "DRAW";
interface Match {
  slot: number;
  game: number;
  home: string;
  away: string;
  boards: Board[];
}

/** Board i: white is the home team on odd boards, the away team on even boards; scores from the board results. */
function match(slot: number, home: string, away: string, boards: Board[], game = 1): Match {
  return { slot, game, home, away, boards };
}

function teamPairing(m: Match) {
  let homeScore = 0;
  let awayScore = 0;
  m.boards.forEach((r, i) => {
    const whiteIsHome = i % 2 === 0;
    const [w, b] = r === "WHITE_WIN" ? [1, 0] : r === "BLACK_WIN" ? [0, 1] : [0.5, 0.5];
    homeScore += whiteIsHome ? w : b;
    awayScore += whiteIsHome ? b : w;
  });
  return {
    koBracketSlot: m.slot,
    koMatchNumber: m.game,
    homeTeamId: m.home,
    awayTeamId: m.away,
    homeScore,
    awayScore,
    boardPairings: m.boards.map((result, i) => ({ result, boardNumber: i + 1, whiteIsHome: i % 2 === 0 })),
  };
}

function round(
  roundNumber: number,
  koBracketType: string,
  koRoundIndex: number,
  matches: Match[],
  tiebreak: { stage: string; parent: number } | null = null,
) {
  return {
    roundNumber,
    status: "COMPLETED",
    stageId: "s0",
    koBracketType,
    koRoundIndex,
    koTiebreakStage: tiebreak?.stage ?? null,
    koParentRoundNumber: tiebreak?.parent ?? null,
    koManualResolutions: null,
    teamPairings: matches.map(teamPairing),
  };
}

// Home team on board 1 White: "home wins" on board 1 = WHITE_WIN, on board 2 (away White) = BLACK_WIN.
const HOME_2_0: Board[] = ["WHITE_WIN", "BLACK_WIN"];
const LEVEL_1_1: Board[] = ["WHITE_WIN", "WHITE_WIN"]; // home wins board 1, away wins board 2
const SEMIS = round(1, "WINNER", 0, [match(1, "A", "D", HOME_2_0), match(2, "B", "C", HOME_2_0)]);
const FINAL = round(2, "WINNER", 1, [match(1, "A", "B", ["WHITE_WIN", "DRAW"])]);

const VARIANTS = {
  PLAYED: [SEMIS, FINAL, round(3, "THIRD_PLACE", 0, [match(1, "D", "C", HOME_2_0)])],
  NONE: [SEMIS, FINAL],
  BLITZ: [
    SEMIS,
    FINAL,
    round(3, "THIRD_PLACE", 0, [match(1, "C", "D", LEVEL_1_1)]),
    round(
      4,
      "THIRD_PLACE",
      0,
      // C home: board 1 drawn, board 2 D (White) wins → C ½, D 1½; D home: 1–1.
      [match(1, "C", "D", ["DRAW", "WHITE_WIN"], 1), match(1, "D", "C", LEVEL_1_1, 2)],
      { stage: "BLITZ", parent: 3 },
    ),
  ],
  ARMAGEDDON: [
    SEMIS,
    FINAL,
    round(3, "THIRD_PLACE", 0, [match(1, "C", "D", LEVEL_1_1)]),
    round(4, "THIRD_PLACE", 0, [match(1, "C", "D", ["DRAW"])], { stage: "ARMAGEDDON", parent: 3 }),
  ],
  ARMAGEDDON_WON: [
    SEMIS,
    FINAL,
    round(3, "THIRD_PLACE", 0, [match(1, "C", "D", LEVEL_1_1)]),
    round(4, "THIRD_PLACE", 0, [match(1, "C", "D", ["WHITE_WIN"])], { stage: "ARMAGEDDON", parent: 3 }),
  ],
} as const;
type Variant = keyof typeof VARIANTS;

const EXPECTED: Record<Variant, Record<string, number>> = {
  PLAYED: { A: 1, B: 2, D: 3, C: 4 },
  NONE: { A: 1, B: 2, C: 3, D: 3 },
  BLITZ: { A: 1, B: 2, D: 3, C: 4 },
  ARMAGEDDON: { A: 1, B: 2, D: 3, C: 4 },
  ARMAGEDDON_WON: { A: 1, B: 2, C: 3, D: 4 },
};

const TEAMS = ["A", "B", "C", "D"].map((id) => ({ id, name: `Team ${id}`, active: true }));

function install(variant: Variant) {
  const rounds = VARIANTS[variant];
  db.tournament.findUnique.mockResolvedValue({
    id: "t1",
    status: "COMPLETED",
    koTotalRounds: 2,
    koBracketFormat: "SINGLE_ELIMINATION",
    koGrandFinalMode: null,
  });
  db.round.findMany.mockImplementation(async ({ where }: { where: { status?: string; roundNumber?: { lte: number } } }) =>
    structuredClone(
      rounds.filter(
        (r) =>
          (where.status === undefined || r.status === where.status) &&
          (where.roundNumber === undefined || r.roundNumber <= where.roundNumber.lte),
      ),
    ),
  );
  db.team.findMany.mockResolvedValue(TEAMS);
}

beforeEach(() => {
  vi.clearAllMocks();
  db.categoryConfig.findMany.mockResolvedValue([]);
});

const VARIANT_NAMES = Object.keys(VARIANTS) as Variant[];

// ─── Standings / bracket ranks ────────────────────────────

describe("the team standings by the bracket (arbiter, public standings, kiosk table)", () => {
  it.each(VARIANT_NAMES)("%s", async (variant) => {
    install(variant);
    const { entries } = await calculateTeamKoStandings("t1");
    expect(Object.fromEntries(entries.map((e) => [e.playerId, e.rank]))).toEqual(EXPECTED[variant]);
    expect(Object.fromEntries((await loadBracketRanks("t1", "KNOCKOUT_TEAM"))!)).toEqual(EXPECTED[variant]);
  });

  it("after the final, before the third-place match is played: C and D still share 3rd", async () => {
    install("PLAYED");
    const { entries } = await calculateTeamKoStandings("t1", { upToRound: 2 });
    expect(Object.fromEntries(entries.map((e) => [e.playerId, e.rank]))).toEqual({ A: 1, B: 2, C: 3, D: 3 });
  });
});

// ─── Knockout progress report + Excel ─────────────────────

const LABELS = { white: "w", black: "b", tiebreak: (own: string, opp: string) => `TB ${own}–${opp}` };

describe("the knockout progress report of a team bracket", () => {
  it.each(VARIANT_NAMES)("%s: rows in bracket order with the bracket ranks", async (variant) => {
    install(variant);
    const table = await loadKnockoutProgressTable("t1", "KNOCKOUT_TEAM");
    expect(table.team).toBe(true);
    expect(Object.fromEntries(table.rows.map((r) => [r.entrantId, r.rank]))).toEqual(EXPECTED[variant]);
    const ranks = table.rows.map((r) => r.rank);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });

  it("PLAYED: a third-place column after the final; D won it 2–0, C lost it", async () => {
    install("PLAYED");
    const table = await loadKnockoutProgressTable("t1", "KNOCKOUT_TEAM");
    expect(table.columns.map((c) => [c.koBracketType, c.roundNumbers])).toEqual([
      ["WINNER", [1]],
      ["WINNER", [2]],
      ["THIRD_PLACE", [3]],
    ]);
    const third = (id: string) => table.rows.find((r) => r.entrantId === id)!.cells[2];
    expect(third("D")).toMatchObject({ kind: "match", opponentId: "C", score: 2, opponentScore: 0, tiebreakScore: null, outcome: "won" });
    expect(third("C")).toMatchObject({ kind: "match", opponentId: "D", score: 0, opponentScore: 2, outcome: "lost" });
    expect(third("A").kind).toBe("absent");
  });

  it("NONE: no third-place column", async () => {
    install("NONE");
    const table = await loadKnockoutProgressTable("t1", "KNOCKOUT_TEAM");
    expect(table.columns.map((c) => c.koBracketType)).toEqual(["WINNER", "WINNER"]);
  });

  it("BLITZ: the tiebreak matches fold into the third-place column: 1–1, TB 2½–1½ for D", async () => {
    install("BLITZ");
    const table = await loadKnockoutProgressTable("t1", "KNOCKOUT_TEAM");
    expect(table.columns.at(-1)).toMatchObject({ koBracketType: "THIRD_PLACE", roundNumbers: [3, 4] });
    const d = table.rows.find((r) => r.entrantId === "D")!;
    const c = table.rows.find((r) => r.entrantId === "C")!;
    expect(d.cells[2]).toMatchObject({ score: 1, opponentScore: 1, tiebreakScore: 2.5, opponentTiebreakScore: 1.5, outcome: "won" });
    expect(c.cells[2]).toMatchObject({ tiebreakScore: 1.5, opponentTiebreakScore: 2.5, outcome: "lost" });
    expect(formatKnockoutProgressCell(d.cells[2], LABELS)).toBe(`${c.position} 1–1 TB 2½–1½`);
  });

  it("ARMAGEDDON drawn: TB ½–½, but D (Black) has won and C lost", async () => {
    install("ARMAGEDDON");
    const table = await loadKnockoutProgressTable("t1", "KNOCKOUT_TEAM");
    const d = table.rows.find((r) => r.entrantId === "D")!;
    const c = table.rows.find((r) => r.entrantId === "C")!;
    expect(d.cells[2]).toMatchObject({ tiebreakScore: 0.5, opponentTiebreakScore: 0.5, outcome: "won" });
    expect(c.cells[2]).toMatchObject({ outcome: "lost" });
  });

  it.each(VARIANT_NAMES)("%s: the Excel sheet's place column", async (variant) => {
    install(variant);
    const table = await loadKnockoutProgressTable("t1", "KNOCKOUT_TEAM");
    const wb = await buildKnockoutProgressWorkbook(
      { name: "Cup", type: "KNOCKOUT_TEAM", dateFrom: null, dateTo: null, location: null },
      table,
      {
        title: "Progress",
        name: "Name",
        team: "Team",
        place: "Place",
        white: "w",
        black: "b",
        tiebreak: LABELS.tiebreak,
        won: "won",
        lost: "lost",
        open: "open",
        column: (col) => `${col.koBracketType} ${col.roundNumber}`,
      },
      new ExcelJS.Workbook(),
    );
    const sheet = wb.worksheets[0];
    const header = sheet.getRow(5).values as unknown[];
    const placeCol = header.indexOf("Place");
    expect(header[2]).toBe("Team");
    const rows = table.rows.map((_, i) => sheet.getRow(6 + i));
    expect(Object.fromEntries(rows.map((r) => [String(r.getCell(2).value).replace("Team ", ""), r.getCell(placeCol).value]))).toEqual(
      EXPECTED[variant],
    );
  });
});

// ─── Prize list ───────────────────────────────────────────

describe("the prize list of a team knockout: places 3 and 4 from the bracket", () => {
  const PRIZES = [
    { place: 1, amount: 400 },
    { place: 2, amount: 300 },
    { place: 3, amount: 200 },
    { place: 4, amount: 100 },
  ];
  /**
   * The score table (team standings) disagrees with the bracket on purpose:
   * C has the most match points (the tiebreak matches count in it), A fewer
   * than B. A bracket decides places, not points.
   */
  const SCORE_ROWS = [
    { teamId: "C", name: "Team C", rank: 1, matchPoints: 6, gamePoints: 7, averageRating: 1800 },
    { teamId: "B", name: "Team B", rank: 2, matchPoints: 4, gamePoints: 5, averageRating: 1900 },
    { teamId: "A", name: "Team A", rank: 3, matchPoints: 4, gamePoints: 4, averageRating: 2000 },
    { teamId: "D", name: "Team D", rank: 4, matchPoints: 2, gamePoints: 3, averageRating: 1700 },
  ];
  const INFO = { name: "Cup", type: "KNOCKOUT_TEAM" as const, dateFrom: null, dateTo: null, location: null };

  async function prizes(variant: Variant, prizeSplitMethod: string) {
    install(variant);
    db.prizeConfig.findMany.mockResolvedValue(PRIZES);
    calculateTeamStandings.mockResolvedValue({ rows: SCORE_ROWS });
    const list = await loadPrizeList("t1", INFO, {
      prizeCurrency: "EUR",
      prizeSplitMethod,
      rounds: VARIANTS[variant].map((r) => ({ roundNumber: r.roundNumber, stageId: "s0", status: "COMPLETED" })) as never,
    });
    return list.entries.map((e) => [e.place, e.name, e.score, e.amount]);
  }

  it.each(["PLAYED", "BLITZ", "ARMAGEDDON"] as const)("%s: D 3rd (200), C 4th (100)", async (variant) => {
    expect(await prizes(variant, "HORT")).toEqual([
      [1, "Team A", null, 400],
      [2, "Team B", null, 300],
      [3, "Team D", null, 200],
      [4, "Team C", null, 100],
    ]);
  });

  it("ARMAGEDDON won by White: C 3rd, D 4th", async () => {
    expect((await prizes("ARMAGEDDON_WON", "HORT")).slice(2)).toEqual([
      [3, "Team C", null, 200],
      [4, "Team D", null, 100],
    ]);
  });

  it("NONE, HORT: C and D share 3rd and pool the 3rd and 4th prizes (150 each)", async () => {
    expect((await prizes("NONE", "HORT")).slice(2)).toEqual([
      [3, "Team C", null, 150],
      [3, "Team D", null, 150],
    ]);
  });

  it("NONE, EQUAL_SPLIT: 150 each as well", async () => {
    expect((await prizes("NONE", "EQUAL_SPLIT")).slice(2).map((e) => e[3])).toEqual([150, 150]);
  });

  it("NONE, NO_SPLIT: no sharing — the n-th row gets the place-n prize (C before D: the score table's order inside the shared rank)", async () => {
    expect((await prizes("NONE", "NO_SPLIT")).slice(2)).toEqual([
      [3, "Team C", null, 200],
      [4, "Team D", null, 100],
    ]);
  });
});
