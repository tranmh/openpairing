import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";

/**
 * The per-game colour-swap button of the read-mode pairings table: a game
 * played online (started, not aborted) keeps its seats, so the button is not
 * offered (the swap route answers PAIRING_HAS_RESULT for it).
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { PairingsTable } from "../pairings-table";

const player = (id: string, name: string) => ({
  id,
  name,
  ratingNational: 2000,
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
  swapColors: "SwapColorsLabel",
  scoreBefore: "Points before this round",
};

function swapButtons(onlineGame: { status: string } | null): number {
  const html = renderToStaticMarkup(
    <PairingsTable
      pairings={[
        {
          id: "g1",
          boardNumber: 1,
          result: "NOT_PLAYED",
          whitePlayer: player("pA", "Alice"),
          blackPlayer: player("pB", "Bob"),
          onlineGame,
        },
      ]}
      status="IN_PROGRESS"
      sortingDisplay="NATIONAL_RATING"
      onResultChange={() => {}}
      onSwapColors={() => {}}
      readOnly
      labels={LABELS}
    />,
  );
  return (html.match(/aria-label="SwapColorsLabel"/g) ?? []).length;
}

describe("PairingsTable colour swap and online play", () => {
  it("offers the swap without an online game and for an aborted one", () => {
    expect(swapButtons(null)).toBe(1);
    expect(swapButtons({ status: "ABORTED" })).toBe(1);
  });

  it.each(["ACTIVE", "PAUSED", "FINISHED"])("hides it for a game played online (%s)", (status) => {
    expect(swapButtons({ status })).toBe(0);
  });
});
