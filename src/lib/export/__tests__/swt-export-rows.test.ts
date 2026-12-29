import { describe, expect, it } from "vitest";
import { parseSwt } from "@/lib/parsers/swt";
import { SwtExportNotSupportedError } from "../swt-export";
import {
  buildSwtExportFiles,
  isSwtExportableStageSystem,
  leagueSwtNotes,
  renumberSwtStageRounds,
  swtExportableStages,
  swtFileStem,
  type SwtPlayerRow,
  type SwtRoundRow,
  type SwtTournamentRow,
} from "../swt-export-rows";

const tournament = (over: Partial<SwtTournamentRow> = {}): SwtTournamentRow => ({
  name: "Jugend-Open Süd",
  type: "SWISS",
  location: null,
  federation: null,
  chiefArbiter: null,
  deputyChiefArbiter: null,
  dateFrom: null,
  dateTo: null,
  timeControl: null,
  rounds: 3,
  boardCount: null,
  ...over,
});

const player = (n: number, over: Partial<SwtPlayerRow> = {}): SwtPlayerRow => ({
  id: `p${n}`,
  name: `Player ${n}`,
  startingRank: n,
  club: null,
  ratingNational: 0,
  ratingInternational: 0,
  fideId: null,
  nationalId: null,
  pkz: null,
  birthDate: null,
  federation: null,
  sex: null,
  title: null,
  active: true,
  group: null,
  ...over,
});

const round = (n: number, pairings: [string, string | null, string][], over: Partial<SwtRoundRow> = {}): SwtRoundRow => ({
  roundNumber: n,
  status: "COMPLETED",
  wamPhase: null,
  pairings: pairings.map(([w, b, result], i) => ({ boardNumber: i + 1, whitePlayerId: w, blackPlayerId: b, result })),
  teamPairings: [],
  ...over,
});

function parsed(bytes: Uint8Array) {
  const p = parseSwt(bytes);
  if (!p.ok) throw new Error(p.error.message);
  return p;
}

describe("buildSwtExportFiles", () => {
  it("one file for a Swiss tournament; rounds without pairings are skipped", () => {
    const files = buildSwtExportFiles(tournament(), [player(1), player(2, { active: false })], [
      round(1, [["p1", "p2", "WHITE_WIN"]]),
      round(2, [], { status: "PENDING" }),
    ]);
    expect(files).toHaveLength(1);
    expect(files[0].fileName).toBe("Jugend-Open_Sued.swt");
    const p = parsed(files[0].bytes);
    expect(p.kind).toBe("individual");
    if (p.kind === "individual") {
      expect(p.input.rounds).toHaveLength(1);
      expect(p.input.players[1].active).toBe(false);
    }
  });

  it("a WAM: one round-robin file per group, from the group rounds only", () => {
    const players = [
      player(1, { group: "Gruppe 1" }),
      player(2, { group: "Gruppe 1" }),
      player(3, { group: "Gruppe 2" }),
      player(4, { group: "Gruppe 2" }),
      player(5, { group: "Gruppe 2" }),
      player(6),
    ];
    const rounds = [
      round(1, [["p1", "p2", "DRAW"], ["p3", "p4", "WHITE_WIN"], ["p5", null, "BYE"]], { wamPhase: "GROUP" }),
      round(2, [["p4", "p5", "BLACK_WIN"], ["p3", null, "BYE"]], { wamPhase: "GROUP" }),
      round(3, [["p1", "p3", "WHITE_WIN"]], { wamPhase: "FINAL" }),
    ];
    const files = buildSwtExportFiles(tournament({ type: "WAM", name: "WAM 2026" }), players, rounds);
    expect(files.map((f) => [f.fileName, f.group])).toEqual([
      ["WAM_2026-Gruppe_1.swt", "Gruppe 1"],
      ["WAM_2026-Gruppe_2.swt", "Gruppe 2"],
    ]);
    const g1 = parsed(files[0].bytes);
    const g2 = parsed(files[1].bytes);
    if (g1.kind !== "individual" || g2.kind !== "individual") throw new Error("individual files expected");
    expect(g1.input.tournament).toMatchObject({ type: "ROUND_ROBIN", name: "WAM 2026 - Gruppe 1", rounds: 1 });
    expect(g1.input.players.map((p) => p.name)).toEqual(["Player 1", "Player 2"]);
    expect(g1.input.rounds).toHaveLength(1);
    expect(g2.input.tournament.rounds).toBe(3);
    expect(g2.input.rounds.map((r) => r.pairings.length)).toEqual([2, 2]);
    // The ungrouped player is noted in every file.
    expect(files[0].notes[0]).toMatchObject({ code: "NOT_REPRESENTABLE", context: { count: 1 } });
  });

  it("a team tournament: boards without a recorded side take it from the rosters", () => {
    const players = [1, 2, 3, 4].map((n) => player(n));
    const teams = [
      { id: "A", name: "A", startingRank: 1, members: [{ playerId: "p1", boardNumber: 1 }, { playerId: "p2", boardNumber: 2 }] },
      { id: "B", name: "B", startingRank: 2, members: [{ playerId: "p3", boardNumber: 1 }, { playerId: "p4", boardNumber: 2 }] },
    ];
    const rounds: SwtRoundRow[] = [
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
            boardPairings: [
              { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p3", result: "DRAW", whiteIsHome: null },
              { boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p2", result: "WHITE_WIN", whiteIsHome: null },
            ],
          },
        ],
      },
    ];
    const files = buildSwtExportFiles(tournament({ type: "RR_TEAM", boardCount: 2, rounds: 1 }), players, rounds, teams);
    const p = parsed(files[0].bytes);
    if (p.kind !== "team") throw new Error("team file expected");
    expect(p.input.tournament.type).toBe("RR_TEAM");
    expect(p.input.rounds[0].matches[0].boards.map((b) => b.whiteIsHome)).toEqual([true, false]);
    expect(files[0].notes.some((n) => n.context && "struckTeams" in n.context)).toBe(false);

    // A team struck by the league regulation: exported as played, with a note.
    const struck = buildSwtExportFiles(tournament({ type: "RR_TEAM", boardCount: 2, rounds: 1 }), players, rounds, teams, new Set(["B"]));
    const q = parsed(struck[0].bytes);
    if (q.kind !== "team") throw new Error("team file expected");
    expect(q.input.rounds[0].matches).toHaveLength(1);
    expect(struck[0].notes).toContainEqual(expect.objectContaining({ code: "NOT_REPRESENTABLE", context: { struckTeams: ["B"] } }));
  });

  it("a league division's rules the file cannot hold are noted (Phase 2b review finding 13)", () => {
    // The plain 2 / 1 / 0 division: nothing to note.
    expect(leagueSwtNotes({ pairingsAccordingTo: "MATCH_POINTS_2_1_0" })).toEqual([]);
    expect(leagueSwtNotes(undefined)).toEqual([]);
    const notes = leagueSwtNotes({
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      boardCount: 8,
      leagueMatchPointsWin: 3,
      leagueOutcomeHalfBoards: true,
      leagueForfeitDeduction: true,
      penaltyTeams: ["B"],
    });
    expect(notes.map((n) => n.code)).toEqual(["NOT_REPRESENTABLE", "NOT_REPRESENTABLE", "NOT_REPRESENTABLE", "NOT_REPRESENTABLE"]);
    expect(notes.map((n) => Object.keys(n.context ?? {})[0] ?? "deduction")).toEqual(["matchPoints", "halfBoards", "penaltyTeams", "deduction"]);
  });

  it("refuses knockout types and knockout stage rounds", () => {
    expect(() => buildSwtExportFiles(tournament({ type: "KNOCKOUT" }), [player(1)], [])).toThrow(SwtExportNotSupportedError);
    expect(() => buildSwtExportFiles(tournament({ type: "KNOCKOUT_TEAM", boardCount: 4 }), [player(1)], [])).toThrow(
      SwtExportNotSupportedError,
    );
    expect(() =>
      buildSwtExportFiles(tournament(), [player(1), player(2)], [round(1, [["p1", "p2", "DRAW"]], { pairingSystem: "KNOCKOUT" })]),
    ).toThrow(/KNOCKOUT/);
    expect(() => buildSwtExportFiles(tournament({ type: "WAM" }), [player(1)], [])).toThrow(/no groups/);
  });

  it("file stems are ASCII", () => {
    expect(swtFileStem("Schach-Open Groß Ärger / 2026")).toBe("Schach-Open_Gross_Aerger_2026");
    expect(swtFileStem("///")).toBe("tournament");
  });
});

describe("stage helpers", () => {
  it("Swiss / round-robin stages (individual and team) and a WAM stage are exportable, brackets are not", () => {
    // WAM (A9): stage 0 of a WAM → knockout pipeline exports its groups, one
    // round-robin file each, like a single-stage WAM.
    for (const s of ["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM", "WAM"]) expect(isSwtExportableStageSystem(s), s).toBe(true);
    for (const s of ["KNOCKOUT", "PLACEMENT_BRACKET", "KNOCKOUT_TEAM"]) expect(isSwtExportableStageSystem(s), s).toBe(false);
  });

  it("offers per-stage exports only in a pipeline, never for a Stichkampf", () => {
    const stage = (pairingSystem: string, isPlayoff = false) => ({ pairingSystem, isPlayoff });
    expect(swtExportableStages([stage("SWISS")])).toEqual([]);
    expect(
      swtExportableStages([stage("SWISS_TEAM"), stage("RR_TEAM", true), stage("KNOCKOUT_TEAM"), stage("RR_TEAM")]),
    ).toEqual([stage("SWISS_TEAM"), stage("RR_TEAM")]);
  });

  it("renumbers a stage's rounds 1..n in play order, keeping every other field", () => {
    const rounds = [round(7, [], { status: "PAIRED" }), round(5, [["p1", "p2", "DRAW"]])];
    expect(renumberSwtStageRounds(rounds).map((r) => [r.roundNumber, r.status, r.pairings.length])).toEqual([
      [1, "COMPLETED", 1],
      [2, "PAIRED", 0],
    ]);
  });
});
