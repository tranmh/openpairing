import { describe, it, expect } from "vitest";
import { parse } from "@echecs/trf";
import { execFile } from "child_process";
import { access, readFile, unlink, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { randomUUID } from "crypto";
import type { GameResult } from "@/generated/prisma/client";
import { roundsToPastGames, teamRoundsToPastGames } from "../converter";
import { pairingInputToTrf, teamPairingInputToTrf } from "../trf-writer";
import type { PairingInput } from "../types";

/**
 * The Swiss engine input with late entrants (docs/plans/arbiter-flexibility.md,
 * Phase 4). A missed round is a bye row `{ white: <entrant>, black: null,
 * result }` in that COMPLETED round (src/lib/late-entry/missed-rounds.ts);
 * `roundsToPastGames` turns it into a past game without an opponent and the
 * TRF writer into a bye column of the entrant's line:
 *
 *   ZERO_POINT_BYE → "-"   (score 0, opponent 0000)
 *   HALF_POINT_BYE → "H"   (score 0.5)
 *   BYE            → "+"   (score 1)
 *   no row at all  → "Z"
 *
 * The same codes in both dialects (the javafo dialect only appends XXC / XXA
 * lines). The points column sums the rows, so the entrant lands in the score
 * group of its missed-round points when the next round is paired, and is not
 * marked withdrawn (no extra "Z" in the round being paired).
 *
 * Note: a full-point BYE row is the same "+" as a pairing-allocated bye, so
 * the engine treats an entrant with a BYE missed round as having had its
 * (forfeit-win-like) unplayed point — as it does for every BYE row today.
 */

const g = (whitePlayerId: string, blackPlayerId: string | null, result: GameResult) => ({
  whitePlayerId,
  blackPlayerId,
  result,
});

/** R1–R2 of the individual scenario; L and M joined after round 2. */
const COMPLETED = [
  { pairings: [g("p1", "p2", "WHITE_WIN"), g("p3", "p4", "DRAW"), g("L", null, "ZERO_POINT_BYE"), g("M", null, "BYE")] },
  { pairings: [g("p1", "p3", "DRAW"), g("p2", "p4", "WHITE_WIN"), g("L", null, "HALF_POINT_BYE"), g("M", null, "BYE")] },
];

const PLAYERS = [
  { id: "p1", rating: 2050 },
  { id: "p2", rating: 2000 },
  { id: "p3", rating: 1950 },
  { id: "p4", rating: 1900 },
  { id: "L", rating: 1850 },
  { id: "M", rating: 1800 },
];

function input(rounds = COMPLETED): PairingInput {
  return { players: PLAYERS, gameHistory: roundsToPastGames(rounds), controls: { totalRounds: 5 } };
}

const pn = (id: string) => PLAYERS.findIndex((p) => p.id === id) + 1;

describe.each(["bbp", "javafo"] as const)("Swiss engine input with late entrants — %s dialect", (dialect) => {
  const parsed = parse(pairingInputToTrf(input(), 3, { dialect }))!;
  const line = (id: string) => parsed.players.find((p) => p.pairingNumber === pn(id))!;

  it("L: '-' for the zero-point bye, 'H' for the half-point bye, 0.5 points, not withdrawn", () => {
    expect(line("L").results).toEqual([
      { round: 1, opponentId: null, color: "-", result: "-" },
      { round: 2, opponentId: null, color: "-", result: "H" },
    ]);
    expect(line("L").points).toBe(0.5);
  });

  it("M: '+' for each full-point bye, 2 points", () => {
    expect(line("M").results.map((r) => r.result)).toEqual(["+", "+"]);
    expect(line("M").points).toBe(2);
  });

  it("L shares the 0.5 score group with p4; nobody has L or M as an opponent", () => {
    const points = Object.fromEntries(PLAYERS.map((p) => [p.id, line(p.id).points]));
    expect(points).toEqual({ p1: 1.5, p2: 1, p3: 1, p4: 0.5, L: 0.5, M: 2 });
    for (const p of parsed.players) {
      for (const r of p.results) {
        expect([pn("L"), pn("M")]).not.toContain(r.opponentId);
      }
    }
  });

  it("an absent round (no row) is 'Z' and scores nothing", () => {
    const withoutR1Row = [
      { pairings: COMPLETED[0].pairings.filter((p) => p.whitePlayerId !== "L") },
      COMPLETED[1],
    ];
    const absent = parse(pairingInputToTrf(input(withoutR1Row), 3, { dialect }))!;
    const l = absent.players.find((p) => p.pairingNumber === pn("L"))!;
    expect(l.results.map((r) => r.result)).toEqual(["Z", "H"]);
    expect(l.points).toBe(0.5);
  });
});

describe("roundsToPastGames — the bye rows", () => {
  it("are past games without an opponent, scored 0 / 0.5 / 1", () => {
    const history = roundsToPastGames(COMPLETED);
    expect(history[0].filter((p) => p.black === "")).toEqual([
      { white: "L", black: "", result: 0, blackScore: 0 },
      { white: "M", black: "", result: 1, blackScore: 0 },
    ]);
    expect(history[1].find((p) => p.white === "L")).toEqual({ white: "L", black: "", result: 0.5, blackScore: 0 });
  });
});

/**
 * Team: a full missed round is the pairing bye (`TeamPairing` with no away
 * team), a zero-point missed round is no row. The engine reads the bye as a
 * WIN (result 1, TRF "+") whatever the tournament's matchPointsForBye — the
 * swiss-team generator's injected cumulative score does the same (see
 * round-generation/__tests__/late-entry-swiss-team.test.ts). Pre-existing
 * inconsistency, kept: with matchPointsForBye = 0 the standings give the bye
 * 0 MP while the engine counts a win.
 */
describe("Swiss team engine input with a late team", () => {
  const TEAM_ROUNDS = [
    { teamPairings: [{ homeTeamId: "A", awayTeamId: "B", homeScore: 3, awayScore: 1 }, { homeTeamId: "C", awayTeamId: "D", homeScore: 2, awayScore: 2 }] },
    {
      teamPairings: [
        { homeTeamId: "A", awayTeamId: "C", homeScore: 2.5, awayScore: 1.5 },
        { homeTeamId: "B", awayTeamId: "D", homeScore: 3, awayScore: 1 },
        // The late team's bye row; the stored homeScore does not matter to the engine.
        { homeTeamId: "T", awayTeamId: null, homeScore: 0, awayScore: 0 },
      ],
    },
  ];

  it("teamRoundsToPastGames: the bye row is a win (a bye worth a win), the row-less round absent", () => {
    const history = teamRoundsToPastGames(TEAM_ROUNDS, 1);
    expect(history[0].some((p) => p.white === "T" || p.black === "T")).toBe(false);
    expect(history[1].find((p) => p.white === "T")).toEqual({ white: "T", black: "", result: 1 });
  });

  it("teamPairingInputToTrf: 'Z' then '+', points as injected, not withdrawn", () => {
    const teams = ["A", "B", "C", "D", "T"].map((id, i) => ({ id, rating: 2000 - i * 50 }));
    const trf = teamPairingInputToTrf(
      { players: teams, gameHistory: teamRoundsToPastGames(TEAM_ROUNDS, 1), controls: { totalRounds: 5 } },
      3,
      new Map([["A", 2], ["B", 1], ["C", 0.5], ["D", 0.5], ["T", 1]]),
    );
    const t = parse(trf)!.players.find((p) => p.pairingNumber === 5)!;
    expect(t.results).toEqual([
      { round: 1, opponentId: null, color: "-", result: "Z" },
      { round: 2, opponentId: null, color: "-", result: "+" },
    ]);
    expect(t.points).toBe(1);
  });
});

// ─── A real bbpPairings run (skipped when bin/bbpPairings is missing) ──────

const BBP_PATH = join(process.cwd(), "bin", "bbpPairings");
async function bbpExists(): Promise<boolean> {
  try {
    await access(BBP_PATH);
    return true;
  } catch {
    return false;
  }
}

describe("bbpPairings pairs the late entrant in its score group", async () => {
  const hasBbp = await bbpExists();

  it.skipIf(!hasBbp)("R3: L (0.5 after a zero- and a half-point bye) meets p4, the other 0.5-point player", async () => {
    const trf = pairingInputToTrf(input(), 3);
    const id = randomUUID();
    const inputPath = join(tmpdir(), `late-entry-${id}.trf`);
    const outputPath = join(tmpdir(), `late-entry-out-${id}.txt`);
    try {
      await writeFile(inputPath, trf);
      const { code, stderr } = await new Promise<{ code: number; stderr: string }>((resolve) => {
        execFile(BBP_PATH, ["--dutch", inputPath, "-p", outputPath], { timeout: 10000 }, (error, _stdout, err) =>
          resolve({ code: error ? 1 : 0, stderr: err ?? "" }),
        );
      });
      expect(code, `bbpPairings failed: ${stderr}\n${trf}`).toBe(0);
      const lines = (await readFile(outputPath, "utf-8")).trim().split("\n");
      const pairs = lines.slice(1, 1 + parseInt(lines[0], 10)).map((l) => l.trim().split(/\s+/).map(Number));
      // Six players, no bye: three boards.
      expect(pairs).toHaveLength(3);
      const lPair = pairs.find((p) => p.includes(pn("L")))!;
      expect(lPair, `L not paired: ${lines.join(" | ")}`).toBeDefined();
      expect(lPair.find((n) => n !== pn("L"))).toBe(pn("p4"));
    } finally {
      await unlink(inputPath).catch(() => {});
      await unlink(outputPath).catch(() => {});
    }
  });
});
