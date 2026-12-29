import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// The global key-only mock (src/test/setup-intl.ts) has no `useFormatter`;
// dates render as their ISO string here, params as JSON.
vi.mock("next-intl", () => ({
  useTranslations: (namespace?: string) => (key: string, params?: Record<string, unknown>) =>
    `${namespace ? `${namespace}.` : ""}${key}${params ? JSON.stringify(params) : ""}`,
  useFormatter: () => ({ dateTime: (d: Date) => d.toISOString() }),
}));

import type { KioskMatchDaySnapshot } from "@/lib/kiosk/snapshots";
import type { MatchCard } from "@/lib/league/match-card";
import { KioskMatchDayView, kioskPoints, matchScore } from "../matchday-view";

/**
 * The kiosk's match day view (team leagues, Phase 6 item 8): one card per
 * match with its score and marks, facts, boards with names only when public.
 */

const FACTS: MatchCard["facts"] = {
  at: "2027-01-17T09:00:00.000Z",
  dateSource: "match",
  venue: { number: 1, name: "Clubhaus", address: "Hauptstr. 1" },
  venueId: "v1",
  venueSource: "match",
  hostClubId: null,
  central: false,
  postponed: false,
  postponedFrom: null,
  clubRemark: "Entrance via the garden",
  directorRemark: null,
};

const player = (name: string, rating: number, title: string | null = null) => ({ playerId: name, name, title, rating });

function card(over: Partial<MatchCard>): MatchCard {
  return {
    id: "m1",
    roundNumber: 2,
    home: { id: "h", name: "Home", clubId: null, clubName: null },
    away: { id: "a", name: "Away", clubId: null, clubName: null },
    homeScore: 1.5,
    awayScore: 0.5,
    decided: true,
    report: null,
    official: false,
    lineupsPublic: true,
    boards: [
      { board: 1, home: player("Anna", 2100, "FM"), away: player("Bert", 1990), homeColor: "white", result: "DRAW", officialResult: null, homePoints: 0.5, awayPoints: 0.5, forfeit: false },
      { board: 2, home: player("Cleo", 1800), away: null, homeColor: "black", result: "BLACK_WIN_FORFEIT", officialResult: null, homePoints: 1, awayPoints: 0, forfeit: true },
    ],
    facts: FACTS,
    ...over,
  };
}

function snapshot(matches: MatchCard[]): KioskMatchDaySnapshot {
  return {
    variant: "matchday",
    tournamentName: "Division A",
    tournamentType: "RR_TEAM",
    round: 2,
    roundStatus: "IN_PROGRESS",
    availableRounds: [{ roundNumber: 2, status: "IN_PROGRESS" }],
    date: "2027-01-17T09:00:00.000Z",
    matches,
    updatedAt: "2027-01-17T12:00:00.000Z",
  };
}

const render = (s: KioskMatchDaySnapshot) =>
  renderToStaticMarkup(<KioskMatchDayView snapshot={s} />).replaceAll("&quot;", '"');

describe("kiosk match day view", () => {
  it("a decided match: score, facts, club remark, boards with names, colours and forfeits", () => {
    const html = render(snapshot([card({})]));
    expect(html).toContain('kiosk.matchDayHeading{"round":2}');
    expect(html).toContain("1½ : ½");
    expect(html).toContain("Clubhaus, Hauptstr. 1");
    expect(html).toContain("Entrance via the garden");
    expect(html).toMatch(/FM<\/span>Anna/);
    expect(html).toContain("kiosk.white");
    expect(html).toContain("kiosk.black");
    expect(html).toContain("kiosk.forfeit");
    expect(html).toContain("kiosk.emptySeat");
    // The card is named by its heading.
    expect(html).toMatch(/<section aria-labelledby="kiosk-match-m1"[^>]*><h3 id="kiosk-match-m1"/);
    expect(html).not.toContain("kiosk-match-report-mark");
  });

  it("a held match: the mark in words, no score, no board result", () => {
    const held = card({
      report: "held",
      homeScore: null,
      awayScore: null,
      decided: false,
      lineupsPublic: false,
      boards: card({}).boards.map((b) => ({ ...b, home: null, away: null, result: null, homePoints: null, awayPoints: null, forfeit: false })),
    });
    const html = render(snapshot([held]));
    expect(html).toContain("kiosk.resultAwaitingApproval");
    expect(html).toContain("kiosk.lineupsNotPublic");
    expect(html).not.toContain("Anna");
    expect(html).not.toContain("kiosk.emptySeat");
    expect(matchScore(held)).toBe("–");
  });

  it("an unconfirmed match with an official score: both marks, the played result beside the board's points", () => {
    const html = render(
      snapshot([
        card({
          report: "unconfirmed",
          official: true,
          boards: [
            { board: 1, home: player("Anna", 2100), away: player("Bert", 1990), homeColor: "white", result: "DRAW", officialResult: "WHITE_WIN_FORFEIT", homePoints: 1, awayPoints: 0, forfeit: true },
          ],
        }),
      ]),
    );
    expect(html).toContain("kiosk.resultUnconfirmed");
    expect(html).toContain("kiosk.officialScoreNote");
    expect(html).toContain('kiosk.playedAs{"result":"½ : ½"}');
  });

  it("a match without boards: the lineups are not in yet; a postponed match says so", () => {
    const html = render(
      snapshot([card({ boards: [], decided: false, homeScore: 0, awayScore: 0, facts: { ...FACTS, postponed: true, postponedFrom: "2027-01-10T09:00:00.000Z" } })]),
    );
    expect(html).toContain("kiosk.lineupsPending");
    expect(html).toContain('matchFacts.postponedFrom{"date":"2027-01-10T09:00:00.000Z"}');
    // Nothing entered yet: no score (as the public match card).
    expect(html).toMatch(/data-testid="kiosk-match-score"[^>]*>–</);
  });

  it("empty and unsupported variants", () => {
    const base = { tournamentName: "X", tournamentType: "RR_TEAM" as const, updatedAt: "2027-01-17T12:00:00.000Z" };
    expect(render({ ...base, variant: "empty" })).toContain("kiosk.noPairingsYet");
    expect(render({ ...base, variant: "unsupported" })).toContain("kiosk.matchDayUnsupported");
  });

  it("points as a kiosk shows them", () => {
    expect([0, 0.5, 1, 2.5, 4].map(kioskPoints)).toEqual(["0", "½", "1", "2½", "4"]);
  });
});
