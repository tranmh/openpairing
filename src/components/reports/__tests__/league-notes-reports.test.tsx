// The league footnotes and the row mark on the crosstable, the progress table
// and the prize list (Phase 2b review findings 1 / 12): a team whose totals
// carry a deduction (a penalty, the § 15 (6) deduction) is marked and the
// notes under the table name the deduction, as the standings do.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CrosstableReport } from "../crosstable-report";
import { ProgressReport } from "../progress-report";
import { PrizeListReport } from "../prize-list-report";
import { buildTeamCrosstableMatrix } from "@/lib/reports/crosstable";
import { buildTeamProgressTable } from "@/lib/reports/progress";
import type { LeagueTableNote } from "@/lib/league/table-notes";

const tournament = { name: "Liga", type: "RR_TEAM", dateFrom: null, dateTo: null, location: null };
const standings = [
  { teamId: "a", name: "Alpha", rank: 1, matchPoints: 2, gamePoints: 4.5, forfeitDeduction: 1.5 },
  { teamId: "b", name: "Beta", rank: 2, matchPoints: 0, gamePoints: 1.5, penalty: { matchPoints: 2, boardPoints: 0 } },
  { teamId: "c", name: "Gamma", rank: 3, matchPoints: 0, gamePoints: 0 },
];
const rounds = [{ roundNumber: 1, teamPairings: [{ homeTeamId: "a", awayTeamId: "b", homeScore: 2.5, awayScore: 1.5, boardPairings: [] }] }];
const notes: LeagueTableNote[] = [{ key: "forfeitDeduction", params: { team: "Alpha", boardPoints: "1.5" } }];

describe("league footnotes on the reports", () => {
  it("the matrix and the progress rows mark the teams with a deduction", () => {
    expect(buildTeamCrosstableMatrix(standings, rounds).map((r) => r.deducted ?? false)).toEqual([true, true, false]);
    const progress = buildTeamProgressTable(standings, rounds, {
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      matchPointsForBye: 0,
      pointsForBye: 0,
      boardCount: 4,
    });
    expect(progress.rows.map((r) => r.deducted ?? false)).toEqual([true, true, false]);
  });

  it("the crosstable shows the marks and the notes", () => {
    const html = renderToStaticMarkup(
      <CrosstableReport tournament={tournament} rows={[]} teamRows={buildTeamCrosstableMatrix(standings, rounds)} isTeam teamNotes={notes} />,
    );
    expect(html.match(/data-testid="deduction-mark"/g)).toHaveLength(2);
    expect(html).toContain('data-testid="league-table-notes"');
    expect(html).toContain('data-note="forfeitDeduction"');
  });

  it("the progress table shows the notes of its table", () => {
    const table = {
      ...buildTeamProgressTable(standings, rounds, { pairingsAccordingTo: "MATCH_POINTS_2_1_0", matchPointsForBye: 0, pointsForBye: 0, boardCount: 4 }),
      notes,
    };
    const html = renderToStaticMarkup(<ProgressReport tournament={tournament} table={null} teamTable={table} isTeam />);
    expect(html.match(/data-testid="deduction-mark"/g)).toHaveLength(2);
    expect(html).toContain('data-note="forfeitDeduction"');
  });

  it("the prize list shows the notes of the ranking it follows; none without", () => {
    const entries = [{ place: 1, playerName: "Alpha", rating: 0, score: 2, amount: 100, currency: "EUR" }];
    expect(renderToStaticMarkup(<PrizeListReport tournament={tournament} entries={entries} splitMethod="HORT" leagueNotes={notes} />)).toContain(
      'data-note="forfeitDeduction"',
    );
    expect(renderToStaticMarkup(<PrizeListReport tournament={tournament} entries={entries} splitMethod="HORT" />)).not.toContain("league-table-notes");
  });
});
