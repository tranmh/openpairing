/**
 * Smoke test (team leagues, Phase 6): the published league seasons of
 * Phase 1 (`src/lib/tiebreak/__tests__/fixtures/real/{nuliga,schachbundesliga}`,
 * pseudonymized, with board data) replayed through the player statistics.
 *
 * The statistics are not published by those sources, so the checks are the
 * invariants that tie them to the match scores: every team's players' points
 * at the board plus their forfeit wins (a full point each) and forfeit draws
 * add up to the team's board points of the season; appearances = games +
 * forfeit wins; the top-scorer list is ordered and its ranks shared on ties.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import type { LeagueFixture } from "@/lib/tiebreak/__tests__/league-fixture";
import { playerStatLines, topScorers, withRanks, sameTopScore, type StatsBoard, type StatsPlayer } from "../player-stats";

const ROOT = path.join(__dirname, "../../tiebreak/__tests__/fixtures/real");
const FIXTURES = ["nuliga", "schachbundesliga"].flatMap((producer) =>
  readdirSync(path.join(ROOT, producer))
    .filter((f) => f.endsWith(".json") && f !== "expectations.json")
    .map((f) => ({ name: `${producer}/${f}`, file: path.join(ROOT, producer, f) })),
);

/** Home-side result → the result with the home player as White. */
const RESULT: Record<string, GameResult> = {
  "1:0": "WHITE_WIN",
  "0:1": "BLACK_WIN",
  "½:½": "DRAW",
  "+:-": "WHITE_WIN_FORFEIT",
  "-:+": "BLACK_WIN_FORFEIT",
  "-:-": "DOUBLE_FORFEIT",
};
const SWAP: Partial<Record<GameResult, GameResult>> = { WHITE_WIN_FORFEIT: "BLACK_WIN_FORFEIT", BLACK_WIN_FORFEIT: "WHITE_WIN_FORFEIT" };

/**
 * Teams whose published match score differs from its boards in some match (a
 * decision at the green table), by fixture: the board-point sum cannot hold
 * for them, so they are left out of it — explicitly. None today: every
 * published score of these fixtures is its boards' (finding F7 of
 * docs/plans/team-leagues-diff-findings.md). A fixture that gains or loses
 * such a team fails until it is listed here.
 */
const SCORE_NOT_FROM_BOARDS: Record<string, string[]> = {};

function boardsOf(fx: LeagueFixture): StatsBoard[] {
  const team = (id: string) => ({ id, name: id, tournamentId: fx.id, clubId: null });
  const player = (teamId: string, name: string): StatsPlayer => ({ playerId: `${teamId}:${name}`, personKey: `${teamId}:${name}`, name, title: null, rating: 0 });
  const out: StatsBoard[] = [];
  for (const r of fx.rounds) {
    for (const [i, m] of r.matches.entries()) {
      if (!m.away || !m.score) continue;
      for (const b of m.boards) {
        const result = RESULT[b.result];
        if (!result || (!b.home && !b.away)) continue;
        const base = { tournamentId: fx.id, roundNumber: r.round, teamPairingId: `${r.round}-${i}`, boardNumber: b.board, officialResult: null };
        if (b.home) {
          out.push({ ...base, result, white: player(m.home, b.home), black: b.away ? player(m.away, b.away) : null, whiteTeam: team(m.home), blackTeam: b.away ? team(m.away) : null });
        } else {
          // Only the away seat is filled: the away player sits as "white" facing an empty seat.
          out.push({ ...base, result: SWAP[result] ?? result, white: player(m.away, b.away!), black: null, whiteTeam: team(m.away), blackTeam: null });
        }
      }
    }
  }
  return out;
}

describe.each(FIXTURES)("player statistics replay $name", ({ name, file }) => {
  const fx = JSON.parse(readFileSync(file, "utf8")) as LeagueFixture;
  const boards = boardsOf(fx);
  const lines = playerStatLines(boards);

  it("each team's players' points + forfeit wins (+ half of forfeit draws) = the team's board points", () => {
    const teamBoardPoints = new Map<string, number>();
    for (const r of fx.rounds) {
      for (const m of r.matches) {
        if (!m.away || !m.score) continue;
        teamBoardPoints.set(m.home, (teamBoardPoints.get(m.home) ?? 0) + m.score[0]);
        teamBoardPoints.set(m.away, (teamBoardPoints.get(m.away) ?? 0) + m.score[1]);
      }
    }
    const skipped = SCORE_NOT_FROM_BOARDS[name] ?? [];
    const inconsistent: string[] = [];
    let checked = 0;
    for (const t of fx.teams) {
      const own = playerStatLines(boards, { teamIds: new Set([t.id]) });
      const sum = own.reduce((s, l) => s + l.points + l.forfeitWins + l.forfeitDraws * 0.5, 0);
      const expected = teamBoardPoints.get(t.id) ?? 0;
      // A published match score may differ from its boards (a decision at the green table): such a team is listed.
      const consistent = fx.rounds.every((r) =>
        r.matches.every((m) => {
          if (!m.away || !m.score || (m.home !== t.id && m.away !== t.id)) return true;
          const pts = (res: string, home: boolean) =>
            res === "½:½" ? 0.5 : res === "-:-" ? 0 : (res === "1:0" || res === "+:-") === home ? 1 : 0;
          const h = m.boards.reduce((s, b) => s + pts(b.result, true), 0);
          const a = m.boards.reduce((s, b) => s + pts(b.result, false), 0);
          return h === m.score[0] && a === m.score[1];
        }),
      );
      if (!consistent) inconsistent.push(t.id);
      if (skipped.includes(t.id)) continue;
      expect(sum, t.id).toBeCloseTo(expected, 5);
      checked++;
    }
    expect(inconsistent, "teams whose published score is not its boards'").toEqual(skipped);
    expect(checked).toBe(fx.teams.length - skipped.length);
  });

  it("appearances = games + forfeit wins; percentages from the games", () => {
    for (const l of lines) {
      expect(l.appearances).toBe(l.games + l.forfeitWins);
      if (l.games > 0) expect(l.percentage).toBeCloseTo(Math.round((l.points / l.games) * 1000) / 10, 5);
    }
  });

  it("the top-scorer list is ordered by points, ranks shared on ties", () => {
    const ranked = withRanks(topScorers(lines), sameTopScore);
    expect(ranked.length).toBeGreaterThan(0);
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i].points).toBeLessThanOrEqual(ranked[i - 1].points);
      if (sameTopScore(ranked[i], ranked[i - 1])) expect(ranked[i].rank).toBe(ranked[i - 1].rank);
    }
  });
});
