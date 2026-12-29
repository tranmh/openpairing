/**
 * One test per real (pseudonymized) SwissChess `.SWT` file through `parseSwt`,
 * against `fixtures/real/<producer>/expectations.json`. The bytes are read raw
 * (not through the UTF-8 `parsers` smoke test). The individual files' scores
 * are also cross-checked against the independent JSON replay fixtures of the
 * same day (`e2e/fixtures/altbach-2026/expectations.json`), which share the
 * labels. The team file (`kind: "team"`) is checked against its rosters,
 * matches and boards, and its team standings are recomputed here from the
 * boards.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { GameResult } from "@/generated/prisma/client";
import type { AltbachExpectations } from "../../../../../e2e/fixtures/altbach-2026/types";
import { parseSwt } from "..";

interface SwtTeamFixtureExpectation {
  kind: "team";
  players: number;
  teams: number;
  rounds: number;
  roundsPaired: number;
  type: "SWISS_TEAM" | "RR_TEAM";
  status: "SETUP" | "IN_PROGRESS" | "COMPLETED";
  boardCount: number;
  colorForHome: "WHITE" | "BLACK";
  allBoardsSameColor: boolean;
  warningCodes: string[];
  rosters: Record<string, string[]>;
  matches: Record<string, { home: string; away: string | null; score: [number, number]; boards: string[] }[]>;
  standings: Record<string, { matchPoints: number; boardPoints: number }>;
}

interface SwtFixtureExpectation {
  kind?: undefined;
  source: keyof Omit<AltbachExpectations, "sharedPersons">;
  group?: number;
  players: number;
  rounds: number;
  roundsPaired: number;
  type: "SWISS" | "ROUND_ROBIN";
  status: "SETUP" | "IN_PROGRESS" | "COMPLETED";
  games: number;
  scores: Record<string, number>;
  byes: Record<string, { player: string; result: string }[]>;
  forfeits: { round: number; white: string; black: string; result: string }[];
  withdrawn: string[];
  warningCodes: string[];
}

const REAL_DIR = join(__dirname, "fixtures/real");
const ALTBACH: AltbachExpectations = JSON.parse(
  readFileSync(join(__dirname, "../../../../../e2e/fixtures/altbach-2026/expectations.json"), "utf-8"),
);

const POINTS: Partial<Record<GameResult, [number, number]>> = {
  WHITE_WIN: [1, 0],
  BLACK_WIN: [0, 1],
  DRAW: [0.5, 0.5],
  WHITE_WIN_FORFEIT: [1, 0],
  BLACK_WIN_FORFEIT: [0, 1],
  DOUBLE_FORFEIT: [0, 0],
  DRAW_FORFEIT: [0.5, 0.5],
  BYE: [1, 0],
  HALF_POINT_BYE: [0.5, 0],
  ZERO_POINT_BYE: [0, 0],
  NOT_PLAYED: [0, 0],
};

function collectFixtures() {
  const out: { producer: string; file: string; path: string; expected: SwtFixtureExpectation }[] = [];
  const teams: { producer: string; file: string; path: string; expected: SwtTeamFixtureExpectation }[] = [];
  for (const producer of readdirSync(REAL_DIR)) {
    const dir = join(REAL_DIR, producer);
    if (!statSync(dir).isDirectory()) continue;
    const expectations: Record<string, SwtFixtureExpectation | SwtTeamFixtureExpectation> = JSON.parse(
      readFileSync(join(dir, "expectations.json"), "utf-8"),
    );
    for (const [file, expected] of Object.entries(expectations)) {
      if (expected.kind === "team") teams.push({ producer, file, path: join(dir, file), expected });
      else out.push({ producer, file, path: join(dir, file), expected });
    }
  }
  return { individual: out, team: teams };
}

const { individual: fixtures, team: teamFixtures } = collectFixtures();

describe("SWT real-fixture smoke tests (one per producer file)", () => {
  it("discovers the fixtures", () => {
    expect(fixtures.length).toBe(8);
    expect(teamFixtures.map((f) => f.file)).toEqual(["wvmm-u10.swt"]);
  });

  for (const fx of fixtures) {
    it(`[${fx.producer}] ${fx.file}: parses per expectations`, () => {
      const bytes = new Uint8Array(readFileSync(fx.path));
      const parsed = parseSwt(bytes, { fileName: fx.file });
      if (!parsed.ok) throw new Error(`${fx.file}: ${parsed.error.code} ${parsed.error.message}`);
      if (parsed.kind !== "individual") throw new Error(`${fx.file}: read as a team file`);
      const { input } = parsed;
      const exp = fx.expected;

      expect(input.players).toHaveLength(exp.players);
      expect(input.tournament.rounds).toBe(exp.rounds);
      expect(input.rounds).toHaveLength(exp.roundsPaired);
      expect(input.tournament.type).toBe(exp.type);
      expect(input.inferredStatus).toBe(exp.status);
      expect(input.tournament.name).toBe(`Fixture ${fx.file.replace(/\.swt$/, "")}`);
      expect(input.tournament.chiefArbiter).toBe("Arbiter One");
      expect(input.tournament.location).toBe("Venue");
      expect(input.tournament.dateFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect([...new Set(input.warnings.map((w) => w.code))].sort()).toEqual(exp.warningCodes);

      // Starting ranks are 1…n without the bye dummy, every round fully paired.
      expect(input.players.map((p) => p.startingRank)).toEqual(input.players.map((_, i) => i + 1));
      expect(input.players.some((p) => /spielfrei/i.test(p.name))).toBe(false);

      const label = (pn: number) => input.players[pn - 1].name.split(",")[0];
      const scores: Record<string, number> = Object.fromEntries(input.players.map((p) => [label(p.pairingNumber), 0]));
      const byes: SwtFixtureExpectation["byes"] = {};
      const forfeits: SwtFixtureExpectation["forfeits"] = [];
      let games = 0;
      for (const r of input.rounds) {
        expect(r.status).toBe("COMPLETED");
        for (const p of r.pairings) {
          const [w, b] = POINTS[p.result]!;
          scores[label(p.whitePairingNumber)] += w;
          if (p.blackPairingNumber === null) {
            (byes[String(r.roundNumber)] ??= []).push({ player: label(p.whitePairingNumber), result: p.result });
            continue;
          }
          games++;
          scores[label(p.blackPairingNumber)] += b;
          if (p.result.endsWith("FORFEIT")) {
            forfeits.push({
              round: r.roundNumber,
              white: label(p.whitePairingNumber),
              black: label(p.blackPairingNumber),
              result: p.result,
            });
          }
        }
      }
      expect(scores).toEqual(exp.scores);
      expect(byes).toEqual(exp.byes);
      expect(forfeits).toEqual(exp.forfeits);
      expect(games).toBe(exp.games);
      expect(input.players.filter((p) => p.active === false).map((p) => label(p.pairingNumber))).toEqual(exp.withdrawn);

      // Cross-check against the JSON replay fixtures of the same day.
      const altbach = ALTBACH[exp.source];
      for (const [key, score] of Object.entries(scores)) expect(altbach.scores[key], key).toBe(score);
      expect(exp.withdrawn).toEqual(
        altbach.withdrawals.filter((w) => w.player in scores).map((w) => w.player),
      );
      if (exp.group === undefined) {
        expect(input.players).toHaveLength(altbach.playerCount);
        expect(games).toBe(altbach.games);
        expect(Object.fromEntries(Object.entries(byes).map(([r, list]) => [r, list.map((b) => b.player)]))).toEqual(
          altbach.byesPerRound,
        );
        expect(forfeits).toEqual(altbach.forfeits);
      }
    });
  }

  for (const fx of teamFixtures) {
    it(`[${fx.producer}] ${fx.file}: a team file parses per expectations`, () => {
      const parsed = parseSwt(new Uint8Array(readFileSync(fx.path)), { fileName: fx.file });
      if (!parsed.ok) throw new Error(`${fx.file}: ${parsed.error.code} ${parsed.error.message}`);
      if (parsed.kind !== "team") throw new Error(`${fx.file}: read as an individual file`);
      const { input } = parsed;
      const exp = fx.expected;

      expect(input.players).toHaveLength(exp.players);
      expect(input.teams).toHaveLength(exp.teams);
      expect(input.tournament).toMatchObject({
        type: exp.type,
        rounds: exp.rounds,
        boardCount: exp.boardCount,
        colorForHome: exp.colorForHome,
        name: `Fixture ${fx.file.replace(/\.swt$/, "")}`,
        chiefArbiter: "Arbiter One",
      });
      expect(input.allBoardsSameColor).toBe(exp.allBoardsSameColor);
      expect(input.inferredStatus).toBe(exp.status);
      expect(input.rounds).toHaveLength(exp.roundsPaired);
      expect([...new Set(input.warnings.map((w) => w.code))].sort()).toEqual(exp.warningCodes);
      expect(input.players.map((p) => p.startingRank)).toEqual(input.players.map((_, i) => i + 1));

      const label = (pn: number) => input.players[pn - 1].name.split(",")[0];
      const teamName = (rank: number) => input.teams[rank - 1].name;
      expect(Object.fromEntries(input.teams.map((t) => [t.name, t.members.map(label)]))).toEqual(exp.rosters);
      // Every player is in exactly one roster.
      expect(input.teams.flatMap((t) => t.members).sort((a, b) => a - b)).toEqual(input.players.map((p) => p.pairingNumber));

      // Standings recomputed here from the boards: match points 2-1-0, board points.
      const standings = Object.fromEntries(input.teams.map((t) => [t.name, { matchPoints: 0, boardPoints: 0 }]));
      const matches: SwtTeamFixtureExpectation["matches"] = {};
      for (const r of input.rounds) {
        expect(r.status).toBe("COMPLETED");
        matches[String(r.roundNumber)] = r.matches.map((m) => {
          expect(m.awayTeam).not.toBeNull();
          const home = input.teams[m.homeTeam - 1];
          const away = input.teams[m.awayTeam! - 1];
          let hp = 0;
          let ap = 0;
          expect(m.boards.map((b) => b.boardNumber)).toEqual(Array.from({ length: exp.boardCount }, (_, i) => i + 1));
          for (const b of m.boards) {
            // White and black are the two teams' players, the side as recorded.
            const [homePlayer, awayPlayer] = b.whiteIsHome
              ? [b.whitePairingNumber, b.blackPairingNumber!]
              : [b.blackPairingNumber!, b.whitePairingNumber];
            expect(home.members).toContain(homePlayer);
            expect(away.members).toContain(awayPlayer);
            const [w, bl] = POINTS[b.result]!;
            hp += b.whiteIsHome ? w : bl;
            ap += b.whiteIsHome ? bl : w;
          }
          standings[home.name].boardPoints += hp;
          standings[away.name].boardPoints += ap;
          standings[home.name].matchPoints += hp > ap ? 2 : hp === ap ? 1 : 0;
          standings[away.name].matchPoints += ap > hp ? 2 : hp === ap ? 1 : 0;
          return {
            home: teamName(m.homeTeam),
            away: teamName(m.awayTeam!),
            score: [hp, ap] as [number, number],
            boards: m.boards.map(
              (b) => `${b.boardNumber} ${label(b.whitePairingNumber)}-${label(b.blackPairingNumber!)} ${b.result}`,
            ),
          };
        });
        // Every team plays once per round (18 teams, no bye).
        const seen = r.matches.flatMap((m) => [m.homeTeam, m.awayTeam]);
        expect(new Set(seen).size).toBe(seen.length);
      }
      expect(matches).toEqual(exp.matches);
      expect(standings).toEqual(exp.standings);
    });
  }
});
