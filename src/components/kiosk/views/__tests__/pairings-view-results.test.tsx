import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { KioskPairingsSnapshot } from "@/lib/kiosk/snapshots";
import { KioskPairingsView } from "../pairings-view";

/**
 * The result column of the kiosk pairings view, per GameResult. Translations
 * come from the global key-only mock (src/test/setup-intl.ts): "kiosk.bye".
 */

const BASE = {
  tournamentName: "Open",
  tournamentType: "SWISS",
  round: 3,
  roundStatus: "IN_PROGRESS",
  availableRounds: [{ roundNumber: 3, status: "IN_PROGRESS" }],
  chess960: null,
  updatedAt: "2026-12-13T00:00:00.000Z",
} as const;

function individual(result: string, black: boolean): KioskPairingsSnapshot {
  return {
    ...BASE,
    variant: "individual",
    pairings: [
      {
        id: "p1",
        boardNumber: 1,
        whitePlayer: { id: "w", name: "Alice" },
        blackPlayer: black ? { id: "b", name: "Bob" } : null,
        result,
        group: null,
        chess960Sp: null,
        liveGame: null,
      },
    ],
  } as unknown as KioskPairingsSnapshot;
}

/** A team match; `bye` = a team bye (no away team, boards without a black player). */
function team(result: string, bye: boolean): KioskPairingsSnapshot {
  return {
    ...BASE,
    tournamentType: "SWISS_TEAM",
    variant: "team",
    teamPairings: [
      {
        id: "tp1",
        homeTeam: { id: "h", name: "Home" },
        awayTeam: bye ? null : { id: "a", name: "Away" },
        homeScore: bye ? 4 : 2.5,
        awayScore: bye ? 0 : 1.5,
        boards: [
          {
            boardNumber: 1,
            whitePlayerName: "Alice",
            blackPlayerName: bye ? null : "Bob",
            result,
            chess960Sp: null,
          },
        ],
      },
    ],
  } as unknown as KioskPairingsSnapshot;
}

/** The text of the result cell (third column) of the first body row. */
function resultCell(html: string): string {
  const row = html.split("<tbody>")[1]!.split("</tr>")[0]!;
  const cells = [...row.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, ""));
  return cells[2]!;
}

const render = (snapshot: KioskPairingsSnapshot) => renderToStaticMarkup(<KioskPairingsView snapshot={snapshot} />);

const GAME_RESULTS: [string, string][] = [
  ["WHITE_WIN", "1 — 0"],
  ["WHITE_WIN_FORFEIT", "1 — 0"],
  ["BLACK_WIN", "0 — 1"],
  ["BLACK_WIN_FORFEIT", "0 — 1"],
  ["DRAW", "½ — ½"],
  ["DRAW_FORFEIT", "½ — ½"],
  ["DOUBLE_FORFEIT", "0 — 0"],
  ["NOT_PLAYED", "—"],
];

describe("KioskPairingsView result column", () => {
  it.each(GAME_RESULTS)("individual game %s shows %s", (result, shown) => {
    expect(resultCell(render(individual(result, true)))).toBe(shown);
  });

  it.each(GAME_RESULTS)("team board %s shows %s", (result, shown) => {
    expect(resultCell(render(team(result, false)))).toBe(shown);
  });

  it.each(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"])("an individual %s row shows BYE", (result) => {
    expect(resultCell(render(individual(result, false)))).toBe("BYE");
  });

  // A team bye's boards carry the tournament's bye result (BYE when a bye
  // is worth a full point, see swiss-team.ts / late-entry/apply.ts). BYE is
  // the full point: "1" (RESULT_DISPLAY "1 (bye)", compact report "1"), not "½".
  it.each([
    ["BYE", "1"],
    ["HALF_POINT_BYE", "½"],
    ["ZERO_POINT_BYE", "0"],
  ])("a team bye board with %s shows its points, %s", (result, shown) => {
    expect(resultCell(render(team(result, true)))).toBe(shown);
  });
});
