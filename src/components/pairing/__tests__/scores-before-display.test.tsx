import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";

/**
 * Arbiter report: "In der Paarungsliste sollten die aktuellen Punkte stehen,
 * spätestens wenn man in manuelle Paarungen oder manuelle Änderungen geht."
 *
 * The dashboard pairing list shows the points each player takes INTO the round
 * (standings after round n-1, served as `scoresBefore` by the round GET) next to
 * the rating — read mode, both edit-mode seats, bye rows, the bye picker and the
 * add-player list. Team views show match points next to the team name.
 *
 * Real renders (`react-dom/server`) of the pieces; the views themselves (read
 * mode, both edit-mode seats, the bye picker, the add-player list, the team
 * match points, the per-round reload) are driven in
 * view-behaviour/pairings-view.test.tsx and view-behaviour/team-view.test.tsx.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { ScoreBefore, dropRoundsAfter } from "../score-before";
import { PairingsTable } from "../pairings-table";
import { AddPlayerPanel } from "../add-player-panel";

const player = (id: string, name: string, rating: number) => ({
  id,
  name,
  ratingNational: rating,
  ratingInternational: 0,
  startingRank: 1,
});

const LABELS = {
  bd: "Bd",
  white: "White",
  result: "Result",
  black: "Black",
  bye: "(bye)",
  group: "Group",
  swapColors: "Swap",
  scoreBefore: "Points before this round",
};

function table(scoresBefore?: Record<string, number>) {
  return renderToStaticMarkup(
    <PairingsTable
      pairings={[
        {
          id: "g1",
          boardNumber: 1,
          result: "NONE",
          whitePlayer: player("pA", "Alice", 2100),
          blackPlayer: player("pB", "Bob", 2000),
        },
        {
          id: "g2",
          boardNumber: 2,
          result: "BYE",
          whitePlayer: player("pC", "Carol", 1900),
          blackPlayer: null,
        },
      ]}
      status="PAIRED"
      sortingDisplay="NATIONAL_RATING"
      onResultChange={() => {}}
      readOnly
      labels={LABELS}
      scoresBefore={scoresBefore}
    />,
  );
}

describe("ScoreBefore", () => {
  it("renders the formatted score with an accessible label", () => {
    const html = renderToStaticMarkup(<ScoreBefore score={2.5} label="Points before this round" />);
    expect(html).toContain("2.5");
    expect(html).toContain('title="Points before this round"');
    expect(html).toContain("Points before this round");
    expect(html).toContain('data-testid="score-before"');
  });

  it("renders whole scores without a decimal", () => {
    const html = renderToStaticMarkup(<ScoreBefore score={3} label="x" />);
    expect(html).toMatch(/>3</);
    expect(html).not.toContain("3.0");
  });

  it("renders nothing when the score is unknown", () => {
    expect(renderToStaticMarkup(<ScoreBefore score={undefined} label="x" />)).toBe("");
  });
});

describe("dropRoundsAfter", () => {
  it("keeps rounds up to and including k, drops later ones", () => {
    const byRound = { 1: { a: 0 }, 2: { a: 1 }, 3: { a: 2 } };
    expect(dropRoundsAfter(byRound, 2)).toEqual({ 1: { a: 0 }, 2: { a: 1 } });
  });

  it("returns the same reference when nothing is dropped", () => {
    const byRound = { 1: {}, 2: {} };
    expect(dropRoundsAfter(byRound, 5)).toBe(byRound);
  });
});

describe("PairingsTable (read mode)", () => {
  it("shows each player's points before the round — white, black and the bye row", () => {
    const html = table({ pA: 4, pB: 1.5, pC: 0.5 });
    const chips = html.match(/data-testid="score-before"/g) ?? [];
    expect(chips).toHaveLength(3);
    expect(html).toContain(">4<");
    expect(html).toContain(">1.5<");
    expect(html).toContain(">0.5<");
    // Points sit next to the rating, after it.
    expect(html.indexOf("(2100)")).toBeLessThan(html.indexOf(">4<"));
  });

  it("shows no points when the payload has none (round 1, KO, older server)", () => {
    expect(table()).not.toContain("score-before");
    expect(table({})).not.toContain("score-before");
  });
});

describe("AddPlayerPanel", () => {
  it("lists the points of each addable player", () => {
    const html = renderToStaticMarkup(
      <AddPlayerPanel
        show
        onOpen={() => {}}
        loadingPlayers={false}
        availablePlayers={[player("pX", "Xaver", 1800), player("pY", "Yvonne", 1700)]}
        localPairings={[]}
        addPlayerSearch=""
        onSearchChange={() => {}}
        onClose={() => {}}
        onAdd={() => {}}
        sortingDisplay="NATIONAL_RATING"
        getDisplayRating={(p) => p.ratingNational}
        t={(k) => k}
        tc={(k) => k}
        scoresBefore={{ pX: 3, pY: 2.5 }}
        scoreLabel="Points before this round"
      />,
    );
    expect(html.match(/data-testid="score-before"/g) ?? []).toHaveLength(2);
    expect(html).toContain(">2.5<");
  });
});

describe("i18n", () => {
  for (const [locale, messages] of [["de", de], ["en", en]] as const) {
    it(`${locale} has the tooltip keys`, () => {
      expect(typeof messages.pairing.scoreBeforeRound).toBe("string");
      expect(typeof messages.pairing.matchPointsBeforeRound).toBe("string");
    });
  }
});
