// src/lib/export/__tests__/dwz-stage-continuity.test.ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { XMLParser } from "fast-xml-parser";
import { validateXML } from "xmllint-wasm";
import {
  buildDwzExport,
  type DwzGame,
  type DwzPlayer,
  type DwzTournamentData,
} from "../dwz-export";
import {
  PIN_DWZ_TOURNAMENT,
  PIN_DWZ_PLAYERS,
  PIN_DWZ_GAMES,
  PIN_DWZ_OPTIONS,
} from "./fixtures/single-stage-pins";

/**
 * DWZ report of a multi-stage pipeline (docs/plans/multi-stage-pipeline.md
 * §Exports, Phase 11).
 *
 * The DSB rates GAMES, not formats: every classical game of the event belongs in
 * ONE continuous list, in the order it was played, whichever stage produced it.
 * Because round numbering is continuous and tournament-global across stages, the
 * list is simply "all rounds ascending" — the properties pinned here are that
 * nothing is dropped (a Stichkampf is a real rated game), nothing is duplicated
 * (a knockout's two-game match is two rounds, not one game reported twice), and
 * that the declared `<rounds>` covers the bracket rounds beyond the qualifier's
 * planned length.
 */

const XSD_PATH = join(__dirname, "fixtures", "dsb-dwz-tournament-2.5.1.xsd");
const XSD_CONTENTS = readFileSync(XSD_PATH, "utf8");
const parser = new XMLParser({ ignoreAttributes: false });

async function validateAgainstXsd(xml: string): Promise<void> {
  const result = await validateXML({
    xml: [{ fileName: "report.xml", contents: xml }],
    schema: [
      { fileName: "dsb-dwz-tournament-2.5.1.xsd", contents: XSD_CONTENTS },
    ],
  });
  if (!result.valid) {
    throw new Error(
      `DWZ XML failed XSD validation:\n${result.errors.map((e) => e.rawMessage).join("\n")}`,
    );
  }
}

function toArray<T>(v: T | T[] | undefined): T[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

interface RenderedGame {
  round: number;
  white: number | "none";
  black: number | "none";
  pointWhite: string;
  pointBlack: string;
}

function renderedGames(xml: string): RenderedGame[] {
  const doc = parser.parse(xml);
  const games = toArray(
    doc.DSB_DWZ_TournamentReport?.games?.game as
      | Record<string, unknown>
      | Record<string, unknown>[]
      | undefined,
  );
  return games.map((game) => ({
    round: Number(game.round),
    white:
      game.tournamentPlayerNumberWhite !== undefined
        ? Number(game.tournamentPlayerNumberWhite)
        : "none",
    black:
      game.tournamentPlayerNumberBlack !== undefined
        ? Number(game.tournamentPlayerNumberBlack)
        : "none",
    pointWhite: String(game.pointWhite),
    pointBlack: String(game.pointBlack),
  }));
}

/**
 * The canonical pipeline: a 4-round Swiss qualifier with 6 players, a one-round
 * Stichkampf (round 5) resolving the tie at the cut, then a 2-round knockout
 * (rounds 6-7) with a forfeit and a bye. `tournament.rounds` is 4 — the
 * qualifier's planned length — exactly as a pipeline records it before the
 * bracket exists.
 */
const tournament: DwzTournamentData = {
  id: "ckpipeline0000001",
  name: "Pipeline Open 2026",
  type: "SWISS",
  location: "Stuttgart",
  timeControl: "90/40+30+30",
  dateFrom: new Date("2026-05-01"),
  dateTo: new Date("2026-05-05"),
  rounds: 4,
  website: null,
  remarks: null,
  ageGroups: null,
  sender: "Turnierleitung",
};

const player = (rank: number, name: string, active = true): DwzPlayer => ({
  startingRank: rank,
  name,
  ratingInternational: 2000 + rank,
  fideId: null,
  nationalId: `C0101-10${rank}`,
  pkz: null,
  club: "SC Stuttgart",
  birthDate: new Date(Date.UTC(1990 + rank, 5, 15)),
  sex: "M",
  active,
});

const players: DwzPlayer[] = [
  player(1, "Alpha, Ada"),
  player(2, "Bravo, Ben"),
  player(3, "Charlie, Cid"),
  player(4, "Delta, Dee"),
  player(5, "Echo, Eve"),
  player(6, "Foxtrot, Finn", false), // withdrew after the qualifier
];

/** Qualifier rounds 1-4: 3 games each. */
const qualifierGames: DwzGame[] = [
  { round: 1, whiteStartingRank: 1, blackStartingRank: 4, result: "WHITE_WIN" },
  { round: 1, whiteStartingRank: 2, blackStartingRank: 5, result: "DRAW" },
  { round: 1, whiteStartingRank: 3, blackStartingRank: 6, result: "BLACK_WIN" },
  { round: 2, whiteStartingRank: 1, blackStartingRank: 2, result: "DRAW" },
  { round: 2, whiteStartingRank: 6, blackStartingRank: 4, result: "WHITE_WIN" },
  { round: 2, whiteStartingRank: 5, blackStartingRank: 3, result: "WHITE_WIN" },
  { round: 3, whiteStartingRank: 4, blackStartingRank: 5, result: "BLACK_WIN" },
  { round: 3, whiteStartingRank: 2, blackStartingRank: 6, result: "DRAW" },
  { round: 3, whiteStartingRank: 3, blackStartingRank: 1, result: "BLACK_WIN" },
  { round: 4, whiteStartingRank: 1, blackStartingRank: 5, result: "DRAW" },
  { round: 4, whiteStartingRank: 6, blackStartingRank: 3, result: "WHITE_WIN" },
  {
    round: 4,
    whiteStartingRank: 2,
    blackStartingRank: 4,
    result: "WHITE_WIN_FORFEIT",
  },
];

/** Round 5: the Stichkampf mini-stage that resolves the tie at the cut. */
const playoffGames: DwzGame[] = [
  { round: 5, whiteStartingRank: 2, blackStartingRank: 5, result: "WHITE_WIN" },
];

/** Rounds 6-7: the knockout stage, with a bye and a forfeit. */
const bracketGames: DwzGame[] = [
  { round: 6, whiteStartingRank: 1, blackStartingRank: 2, result: "WHITE_WIN" },
  {
    round: 6,
    whiteStartingRank: 5,
    blackStartingRank: null,
    result: "BYE",
  },
  {
    round: 7,
    whiteStartingRank: 1,
    blackStartingRank: 5,
    result: "BLACK_WIN_FORFEIT",
  },
];

const allGames = [...qualifierGames, ...playoffGames, ...bracketGames];

describe("DWZ report across a Swiss → Stichkampf → KO pipeline", () => {
  const xml = buildDwzExport(tournament, players, allGames, PIN_DWZ_OPTIONS);

  it("reports EVERY game exactly once — no omissions, no duplicates", () => {
    const rendered = renderedGames(xml);
    expect(rendered).toHaveLength(allGames.length);
    expect(rendered).toHaveLength(16);
    // Per-round counts: 3+3+3+3 qualifier, 1 playoff, 2+1 bracket.
    const perRound = rendered.reduce<Record<number, number>>((acc, game) => {
      acc[game.round] = (acc[game.round] ?? 0) + 1;
      return acc;
    }, {});
    expect(perRound).toEqual({ 1: 3, 2: 3, 3: 3, 4: 3, 5: 1, 6: 2, 7: 1 });
  });

  it("is the exact game list, in play order, with byes and forfeits classified as in a single-stage KO", () => {
    expect(renderedGames(xml)).toEqual<RenderedGame[]>([
      { round: 1, white: 1, black: 4, pointWhite: "1", pointBlack: "0" },
      { round: 1, white: 2, black: 5, pointWhite: "0.5", pointBlack: "0.5" },
      { round: 1, white: 3, black: 6, pointWhite: "0", pointBlack: "1" },
      { round: 2, white: 1, black: 2, pointWhite: "0.5", pointBlack: "0.5" },
      { round: 2, white: 6, black: 4, pointWhite: "1", pointBlack: "0" },
      { round: 2, white: 5, black: 3, pointWhite: "1", pointBlack: "0" },
      { round: 3, white: 4, black: 5, pointWhite: "0", pointBlack: "1" },
      { round: 3, white: 2, black: 6, pointWhite: "0.5", pointBlack: "0.5" },
      { round: 3, white: 3, black: 1, pointWhite: "0", pointBlack: "1" },
      { round: 4, white: 1, black: 5, pointWhite: "0.5", pointBlack: "0.5" },
      { round: 4, white: 6, black: 3, pointWhite: "1", pointBlack: "0" },
      // Forfeit: walkover codes, never rated — same mapping as single-stage.
      { round: 4, white: 2, black: 4, pointWhite: "+", pointBlack: "-" },
      // The Stichkampf IS a rated game and appears in play order, round 5.
      { round: 5, white: 2, black: 5, pointWhite: "1", pointBlack: "0" },
      { round: 6, white: 1, black: 2, pointWhite: "1", pointBlack: "0" },
      // Bracket bye: no opponent, present side awarded the full point.
      { round: 6, white: 5, black: "none", pointWhite: "+", pointBlack: "-" },
      { round: 7, white: 1, black: 5, pointWhite: "-", pointBlack: "+" },
    ]);
  });

  it("declares enough rounds to cover the bracket beyond tournament.rounds", () => {
    const doc = parser.parse(xml);
    expect(
      Number(doc.DSB_DWZ_TournamentReport.tournament.rounds),
    ).toBe(7);
  });

  it("keeps a withdrawn player who actually played in the file", () => {
    const doc = parser.parse(xml);
    const numbers = toArray(
      doc.DSB_DWZ_TournamentReport.players.player as Record<string, unknown>[],
    ).map((p) => Number(p.tournamentPlayerNumber));
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("validates against the DSB 2.5.1 schema", async () => {
    await validateAgainstXsd(xml);
  });

  it("is order-preserving: the list follows global round order, not input order", () => {
    // Same games handed over shuffled: the exporter renders them in the order
    // given, which is why the ROUTE must query rounds ascending. This pins the
    // contract the route relies on.
    const shuffled = [...bracketGames, ...playoffGames, ...qualifierGames];
    const rounds = renderedGames(
      buildDwzExport(tournament, players, shuffled, PIN_DWZ_OPTIONS),
    ).map((g) => g.round);
    expect(rounds).toEqual([6, 6, 7, 5, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4]);
  });
});

describe("single-stage byte-identity pin", () => {
  it("a classic tournament's DWZ XML is unchanged by the stage pipeline", () => {
    const expected = readFileSync(
      join(__dirname, "fixtures", "crafted", "single-stage-pin.dwz.xml"),
      "utf8",
    );
    expect(
      buildDwzExport(
        PIN_DWZ_TOURNAMENT,
        PIN_DWZ_PLAYERS,
        PIN_DWZ_GAMES,
        PIN_DWZ_OPTIONS,
      ),
    ).toBe(expected);
  });
});
