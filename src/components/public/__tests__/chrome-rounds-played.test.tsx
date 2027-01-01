/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";
import { getTranslations } from "next-intl/server";
import { textOf } from "@/test/server-page";
import { PublicTournamentChrome } from "../public-tournament-chrome";

/**
 * #9 — the hero meta field that used to read just "RUNDE 3 von 9" (which
 * collided with the active round shown on the pairings tab) uses the
 * unambiguous "rounds played" label keys and renders off `roundsPlayed`, not
 * the active `currentRound` — for a finished tournament too.
 */
vi.mock("@/lib/db", () => ({
  db: {
    tournamentImage: { findFirst: async () => null, count: async () => 0 },
    hallPlan: { findUnique: async () => null },
    stage: { count: async () => 0 },
  },
}));
vi.mock("@/lib/images/service", () => ({ imageFilePath: () => "/img" }));

const tournament = (status: string) => ({
  id: "t1",
  name: "Spring",
  type: "SWISS" as const,
  status,
  location: null,
  dateFrom: null,
  dateTo: null,
  rounds: 9,
  timeControl: null,
  timeControlType: "STANDARD",
  registrationOpen: false,
  federation: null,
  ratedFide: false,
  fideRatingType: "STANDARD",
});

beforeEach(() => {
  // A translator that shows the params, so the rendered value can be read.
  vi.mocked(getTranslations).mockImplementation((async (ns?: string) =>
    (key: string, params?: Record<string, unknown>) =>
      `${ns}.${key}${params ? JSON.stringify(params) : ""}`) as never);
});

async function chromeText(status: string, roundsPlayed?: number) {
  return textOf(
    await PublicTournamentChrome({
      basePath: "/public/tournaments/spring",
      activeTab: "standings",
      tournament: tournament(status),
      roundsPlayed,
    }),
  );
}

describe("public chrome rounds-played meta field", () => {
  it("uses the roundsPlayedLabel / roundsPlayedValue keys, valued from roundsPlayed", async () => {
    const text = await chromeText("IN_PROGRESS", 3);
    expect(text).toContain("tournament.roundsPlayedLabel");
    expect(text).toContain('tournament.roundsPlayedValue{"played":3,"total":9}');
  });

  it("drives the field off roundsPlayed: no count, no field (and no bare round label)", async () => {
    const text = await chromeText("IN_PROGRESS");
    expect(text).not.toContain("roundsPlayedLabel");
    expect(text).not.toContain("roundsPlayedValue");
    expect(await chromeText("IN_PROGRESS", 0)).not.toContain("roundsPlayedLabel");
    // The old ambiguous `tc("round")` meta label is gone.
    expect((await chromeText("IN_PROGRESS", 3)).split(" ")).not.toContain("common.round");
  });

  it("shows the rounds-played meta for completed tournaments too (gated on count, not IN_PROGRESS)", async () => {
    // A finished tournament still reads "9 von 9 gespielt".
    expect(await chromeText("COMPLETED", 9)).toContain(
      'tournament.roundsPlayedValue{"played":9,"total":9}',
    );
  });
});
