import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { KioskKoBracketSnapshot, KioskLatestResultsSnapshot } from "@/lib/kiosk/snapshots";
import { KioskLatestResultsView } from "../latest-results-view";
import { KioskKoBracketView } from "../ko-bracket-view";

/**
 * Byes in the kiosk's latest-results and knockout-bracket views: never the
 * raw GameResult enum, always the bye label. Translations come from the
 * global key-only mock (src/test/setup-intl.ts), so the label is "kiosk.bye"
 * and an upper-case "BYE" in the markup can only be the enum.
 */

const BYE_RESULTS = ["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] as const;
const RAW_ENUM = /\b(?:BYE|HALF_POINT_BYE|ZERO_POINT_BYE|NOT_PLAYED|WHITE_WIN|BLACK_WIN|DRAW)\b/;

/** Visible text of the markup, tags dropped. */
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const META = {
  tournamentName: "Open",
  updatedAt: "2026-12-13T00:00:00.000Z",
} as const;

function latestIndividual(result: string, black: string | null): KioskLatestResultsSnapshot {
  return {
    ...META,
    tournamentType: "SWISS",
    entries: [
      {
        pairingId: "p1",
        kind: "individual",
        roundNumber: 3,
        boardNumber: 7,
        whitePlayerName: "Alice",
        blackPlayerName: black,
        result,
        updatedAt: META.updatedAt,
      },
    ],
  } as unknown as KioskLatestResultsSnapshot;
}

function latestTeam(away: string | null): KioskLatestResultsSnapshot {
  return {
    ...META,
    tournamentType: "SWISS_TEAM",
    entries: [
      {
        pairingId: "tp1",
        kind: "team-match",
        roundNumber: 2,
        homeTeamName: "Home",
        awayTeamName: away,
        homeScore: away ? 2.5 : 4,
        awayScore: away ? 1.5 : 0,
        updatedAt: META.updatedAt,
      },
    ],
  } as unknown as KioskLatestResultsSnapshot;
}

function koIndividual(result: string, black: string | null): KioskKoBracketSnapshot {
  return {
    ...META,
    tournamentType: "KNOCKOUT",
    bracketFormat: null,
    grandFinalMode: null,
    chess960Mode: null,
    rounds: [
      {
        roundNumber: 1,
        status: "IN_PROGRESS",
        chess960Sp: null,
        stageRoundLabel: null,
        matches: [
          {
            matchNumber: 1,
            bracketSlot: 1,
            chess960Sp: null,
            whitePlayerName: "Alice",
            blackPlayerName: black,
            whiteTeamName: null,
            blackTeamName: null,
            result,
            boards: [],
            liveGame: null,
          },
        ],
      },
    ],
  } as unknown as KioskKoBracketSnapshot;
}

function koTeam(away: string | null, boardResult: string): KioskKoBracketSnapshot {
  return {
    ...META,
    tournamentType: "KNOCKOUT_TEAM",
    bracketFormat: null,
    grandFinalMode: null,
    chess960Mode: null,
    rounds: [
      {
        roundNumber: 1,
        status: "IN_PROGRESS",
        chess960Sp: null,
        stageRoundLabel: null,
        matches: [
          {
            matchNumber: 1,
            bracketSlot: 1,
            chess960Sp: null,
            whitePlayerName: null,
            blackPlayerName: null,
            whiteTeamName: "Home",
            blackTeamName: away,
            result: away ? "2.5-1.5" : "4-0",
            boards: [
              {
                boardNumber: 1,
                whitePlayerName: "Alice",
                blackPlayerName: away ? "Bob" : null,
                result: boardResult,
                chess960Sp: null,
              },
            ],
          },
        ],
      },
    ],
  } as unknown as KioskKoBracketSnapshot;
}

const latest = (s: KioskLatestResultsSnapshot) => text(renderToStaticMarkup(<KioskLatestResultsView snapshot={s} />));
const ko = (s: KioskKoBracketSnapshot) => text(renderToStaticMarkup(<KioskKoBracketView snapshot={s} />));

describe("kiosk latest results — byes", () => {
  it.each([
    ["BYE", "1"],
    ["HALF_POINT_BYE", "½"],
    ["ZERO_POINT_BYE", "0"],
  ])("an individual %s shows the bye label and %s, not the enum", (result, points) => {
    const shown = latest(latestIndividual(result, null));
    expect(shown).not.toMatch(RAW_ENUM);
    expect(shown).toBe(`R3 · kiosk.board 7 Alice vs kiosk.bye ${points}`);
  });

  it("a team bye shows the bye label and the match score", () => {
    const shown = latest(latestTeam(null));
    expect(shown).not.toMatch(RAW_ENUM);
    expect(shown).toBe("R2 Home vs kiosk.bye 4 — 0");
  });

  it.each([
    ["WHITE_WIN", "1 — 0"],
    ["WHITE_WIN_FORFEIT", "1 — 0"],
    ["BLACK_WIN", "0 — 1"],
    ["BLACK_WIN_FORFEIT", "0 — 1"],
    ["DRAW", "½ — ½"],
    ["DRAW_FORFEIT", "½ — ½"],
    ["DOUBLE_FORFEIT", "0 — 0"],
  ])("a game %s still shows %s", (result, shown) => {
    expect(latest(latestIndividual(result, "Bob"))).toBe(`R3 · kiosk.board 7 Alice vs Bob ${shown}`);
  });

  it("a team match still shows its score", () => {
    expect(latest(latestTeam("Away"))).toBe("R2 Home vs Away 2.5 — 1.5");
  });
});

describe("kiosk knockout bracket — byes", () => {
  it.each(BYE_RESULTS)("a first-round %s shows the bye label, not the enum", (result) => {
    const shown = ko(koIndividual(result, null));
    expect(shown).not.toMatch(RAW_ENUM);
    expect(shown).toContain("kiosk.bye");
  });

  it.each([
    ["BYE", "1"],
    ["HALF_POINT_BYE", "½"],
    ["ZERO_POINT_BYE", "0"],
  ])("a %s gives the player its points, %s", (result, points) => {
    expect(ko(koIndividual(result, null))).toBe(`kiosk.round 1 Alice ${points} kiosk.bye ·`);
  });

  it("a team bye shows the bye label and the match score", () => {
    const shown = ko(koTeam(null, "BYE"));
    expect(shown).not.toMatch(RAW_ENUM);
    expect(shown).toBe("kiosk.round 1 Home 4-0 kiosk.bye");
  });

  it.each([
    ["WHITE_WIN", "Alice 1 Bob 0"],
    ["WHITE_WIN_FORFEIT", "Alice 1 Bob 0"],
    ["BLACK_WIN", "Alice 0 Bob 1"],
    ["BLACK_WIN_FORFEIT", "Alice 0 Bob 1"],
    ["DRAW", "Alice ½ Bob ½"],
    ["DRAW_FORFEIT", "Alice ½ Bob ½"],
    ["DOUBLE_FORFEIT", "Alice 0 Bob 0"],
    ["NOT_PLAYED", "Alice — Bob ·"],
  ])("a game %s still shows %s", (result, shown) => {
    expect(ko(koIndividual(result, "Bob"))).toBe(`kiosk.round 1 ${shown}`);
  });

  it("a team match still shows its score", () => {
    expect(ko(koTeam("Away", "WHITE_WIN"))).toBe("kiosk.round 1 Home 2.5-1.5 Away");
  });
});
