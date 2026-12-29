import { describe, expect, it } from "vitest";
import { parseSwt } from "@/lib/parsers/swt";
import { DIRECTOR_VIEW } from "../match-decided";
import { boardHasOfficialScore, hideHeldResults, matchResultMarks } from "../report-display";
import { kioskTeamMatch } from "@/lib/kiosk/report-marks";
import { buildResultsWorkbook, type TournamentInfo } from "@/lib/export/excel";
import { buildSwtExportFiles, reportSwtNotes, swtBoardResult, type SwtRoundRow } from "@/lib/export/swt-export-rows";

/**
 * Phase 5 review M1 / m19 / m20: how a surface shows a captain report and an
 * official score. The expectations are written per status from the plan's
 * table (docs/plans/team-leagues.md, Phase 5 review fixes), not from the code:
 *
 *   status      director  public, release on  public, release off
 *   OPEN        shown     shown               shown
 *   ENTERED     marked    marked              held
 *   CONFIRMED   marked    marked              held
 *   DISPUTED    marked    marked              held
 *   APPROVED    shown     shown               shown
 */
const TABLE: [status: string | null, director: string, releaseOn: string, releaseOff: string][] = [
  [null, "shown", "shown", "shown"],
  ["OPEN", "shown", "shown", "shown"],
  ["ENTERED", "unconfirmed", "unconfirmed", "held"],
  ["CONFIRMED", "unconfirmed", "unconfirmed", "held"],
  ["DISPUTED", "unconfirmed", "unconfirmed", "held"],
  ["APPROVED", "shown", "shown", "shown"],
];

const boards = (official: string | null = null) => [
  { result: "WHITE_WIN", officialResult: null },
  { result: "BLACK_WIN", officialResult: official },
];

const mark = (m: { report?: string }) => m.report ?? "shown";

describe("matchResultMarks: the report mark per status and view", () => {
  for (const [status, director, on, off] of TABLE) {
    it(`${status ?? "no status"}: director ${director}, public ${on} / ${off}`, () => {
      const match = { reportStatus: status, boardPairings: boards() };
      expect(mark(matchResultMarks(match, DIRECTOR_VIEW))).toBe(director);
      expect(mark(matchResultMarks(match, { publicView: true, releaseResults: true }))).toBe(on);
      expect(mark(matchResultMarks(match, { publicView: true, releaseResults: false }))).toBe(off);
    });
  }

  it("the official-score mark: only where a board's official score differs from its played result, never on a held match", () => {
    expect(boardHasOfficialScore({ result: "WHITE_WIN", officialResult: "WHITE_WIN" })).toBe(false);
    expect(boardHasOfficialScore({ result: "WHITE_WIN" })).toBe(false);
    expect(boardHasOfficialScore({ result: "WHITE_WIN", officialResult: "BLACK_WIN_FORFEIT" })).toBe(true);
    expect(matchResultMarks({ reportStatus: "APPROVED", boardPairings: boards("WHITE_WIN") }, DIRECTOR_VIEW)).toEqual({ official: true });
    expect(matchResultMarks({ reportStatus: "APPROVED", boardPairings: boards("BLACK_WIN") }, DIRECTOR_VIEW)).toEqual({});
    expect(
      matchResultMarks({ reportStatus: "ENTERED", boardPairings: boards("WHITE_WIN") }, { publicView: true, releaseResults: false }),
    ).toEqual({ report: "held" });
  });

  it("a held match shows no result: every board open, 0–0, no official score; other fields kept", () => {
    const match = { id: "m1", homeScore: 2, awayScore: 0, reportStatus: "ENTERED", boardPairings: boards("WHITE_WIN") };
    expect(hideHeldResults(match)).toEqual({
      id: "m1",
      homeScore: 0,
      awayScore: 0,
      reportStatus: "ENTERED",
      boardPairings: [
        { result: "NOT_PLAYED", officialResult: null },
        { result: "NOT_PLAYED", officialResult: null },
      ],
    });
    const kiosk = kioskTeamMatch(match, { publicView: true, releaseResults: false });
    expect(kiosk.marks).toEqual({ report: "held" });
    expect(kiosk.match.homeScore).toBe(0);
    expect(kioskTeamMatch(match, { publicView: true, releaseResults: true })).toEqual({
      match,
      marks: { report: "unconfirmed", official: true },
    });
  });
});

describe("Excel results (the director's export): marked, never held", () => {
  const info: TournamentInfo = { name: "Liga", type: "RR_TEAM", dateFrom: null, dateTo: null, location: null };
  const team = (name: string) => ({ name });
  const match = (over: Record<string, unknown> = {}) => ({
    matchNumber: 1,
    homeTeam: team("A"),
    awayTeam: team("B"),
    homeScore: 2,
    awayScore: 0,
    boardPairings: [
      { boardNumber: 1, whitePlayer: { name: "W1" }, blackPlayer: { name: "B1" }, result: "WHITE_WIN" },
      { boardNumber: 2, whitePlayer: { name: "B2" }, blackPlayer: { name: "W2" }, result: "BLACK_WIN" },
    ],
    ...over,
  });
  async function cells(m: ReturnType<typeof match>) {
    const wb = await buildResultsWorkbook(info, [], 1, [m] as never, true);
    const values: string[] = [];
    wb.worksheets[0].eachRow((row) => row.eachCell((c) => values.push(String(c.value))));
    return values;
  }

  it("a match without a report or official score is written as before", async () => {
    const plain = await cells(match());
    expect(plain.some((v) => v.includes("A 2 - 0 B") && !v.includes("("))).toBe(true);
    expect(plain.some((v) => v.includes("official"))).toBe(false);
  });

  it("an unapproved captain result is marked unconfirmed; an official score is named on the match and the board", async () => {
    expect((await cells(match({ reportStatus: "ENTERED" }))).some((v) => v.includes("A 2 - 0 B (unconfirmed)"))).toBe(true);
    const official = await cells(
      match({
        reportStatus: "APPROVED",
        boardPairings: [
          { boardNumber: 1, whitePlayer: { name: "W1" }, blackPlayer: { name: "B1" }, result: "WHITE_WIN", officialResult: "BLACK_WIN_FORFEIT" },
        ],
      }),
    );
    expect(official.some((v) => v.includes("(official score)"))).toBe(true);
    expect(official.some((v) => /\(official .+\)/.test(v) && v.startsWith("1"))).toBe(true);
  });
});

describe("SWT team export (m20): the official score is written, the played one named in a note", () => {
  const player = (n: number) => ({
    id: `p${n}`, name: `Player ${n}`, startingRank: n, club: null, ratingNational: 0, ratingInternational: 0,
    fideId: null, nationalId: null, pkz: null, birthDate: null, federation: null, sex: null, title: null, active: true, group: null,
  });
  const teams = [
    { id: "A", name: "A", startingRank: 1, members: [{ playerId: "p1", boardNumber: 1 }, { playerId: "p2", boardNumber: 2 }] },
    { id: "B", name: "B", startingRank: 2, members: [{ playerId: "p3", boardNumber: 1 }, { playerId: "p4", boardNumber: 2 }] },
  ];
  const rounds = (reportStatus: string | null, officialResult: string | null): SwtRoundRow[] => [
    {
      roundNumber: 1,
      status: "COMPLETED",
      wamPhase: null,
      pairings: [],
      teamPairings: [
        {
          matchNumber: 1,
          homeTeamId: "A",
          awayTeamId: "B",
          reportStatus,
          boardPairings: [
            { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p3", result: "WHITE_WIN", whiteIsHome: true, officialResult },
            { boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p2", result: "DRAW", whiteIsHome: false },
          ],
        },
      ],
    },
  ];
  const tournament = {
    name: "Liga", type: "RR_TEAM" as const, location: null, federation: null, chiefArbiter: null, deputyChiefArbiter: null,
    dateFrom: null, dateTo: null, timeControl: null, rounds: 1, boardCount: 2,
  };

  it("swtBoardResult: the official score where set, else the played result", () => {
    expect(swtBoardResult({ result: "WHITE_WIN", officialResult: "BLACK_WIN_FORFEIT" })).toBe("BLACK_WIN_FORFEIT");
    expect(swtBoardResult({ result: "WHITE_WIN", officialResult: null })).toBe("WHITE_WIN");
    expect(swtBoardResult({ result: "WHITE_WIN" })).toBe("WHITE_WIN");
  });

  it("a plain team file has no report notes; an official score and an unconfirmed result are noted", () => {
    const plain = buildSwtExportFiles(tournament, [1, 2, 3, 4].map(player), rounds(null, null), teams);
    expect(plain[0].notes.some((n) => n.context && ("officialResult" in n.context || "unconfirmed" in n.context))).toBe(false);

    const files = buildSwtExportFiles(tournament, [1, 2, 3, 4].map(player), rounds("ENTERED", "BLACK_WIN_FORFEIT"), teams);
    const p = parseSwt(files[0].bytes);
    if (!p.ok || p.kind !== "team") throw new Error("team file expected");
    expect(p.input.rounds[0].matches[0].boards[0].result).toBe("BLACK_WIN_FORFEIT");
    expect(files[0].notes).toContainEqual(
      expect.objectContaining({ code: "NOT_REPRESENTABLE", context: expect.objectContaining({ officialResult: "BLACK_WIN_FORFEIT", result: "WHITE_WIN" }) }),
    );
    expect(files[0].notes).toContainEqual(expect.objectContaining({ context: { unconfirmed: ["round 1: A – B"] } }));
    expect(reportSwtNotes(rounds("APPROVED", "WHITE_WIN"), (id) => id ?? "bye")).toEqual([]);
  });
});
