/// <reference types="vitest/globals" />
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { locales } from "@/i18n/config";
import { findElements, textOf } from "@/test/server-page";
import { PublicTournamentChrome } from "../public-tournament-chrome";

// The planned rounds of a tournament in setup: not under test here.
vi.mock("@/lib/load-planned-rounds", () => ({ loadPlannedRounds: async () => null }));
vi.mock("@/lib/db", () => ({
  db: {
    tournamentImage: { findFirst: async () => null, count: async () => 0 },
    hallPlan: { findUnique: async () => null },
    stage: { count: async () => 0 },
  },
}));
vi.mock("@/lib/images/service", () => ({ imageFilePath: () => "/img" }));

const MESSAGES_DIR = join(__dirname, "..", "..", "..", "..", "messages");
function loadBundle(locale: string): { tournament: { statusInProgressHint?: string } } {
  return JSON.parse(readFileSync(join(MESSAGES_DIR, `${locale}.json`), "utf-8"));
}

/**
 * #15 — a help tooltip near the "Laufend" badge must explain that the
 * tournament ends automatically when the final round finishes.
 */
const tournament = (status: string) => ({
  id: "t1",
  name: "Spring",
  type: "SWISS" as const,
  status,
  location: null,
  dateFrom: null,
  dateTo: null,
  rounds: 5,
  timeControl: null,
  timeControlType: "STANDARD",
  registrationOpen: false,
  federation: null,
  ratedFide: false,
  fideRatingType: "STANDARD",
});

/** The elements of the chrome that carry the in-progress hint as their tooltip. */
async function hintTooltips(status: string) {
  const out = await PublicTournamentChrome({
    basePath: "/public/tournaments/spring",
    activeTab: "standings",
    tournament: tournament(status),
  });
  return findElements<{ title?: string }>(out, "span").filter(
    (el) => el.props.title === "tournament.statusInProgressHint",
  );
}

describe("in-progress status hint", () => {
  it("the chrome renders the hint as a tooltip on the live status badge", async () => {
    const tooltips = await hintTooltips("IN_PROGRESS");
    expect(tooltips).toHaveLength(1);
    expect(textOf(tooltips[0])).toBe("tournament.statusInProgress");
    expect(await hintTooltips("SETUP")).toHaveLength(0);
    expect(await hintTooltips("COMPLETED")).toHaveLength(0);
  });

  it("the hint string exists in every configured locale", () => {
    for (const name of locales) {
      const hint = loadBundle(name).tournament.statusInProgressHint;
      expect(hint, `${name}.json tournament.statusInProgressHint`).toBeTruthy();
      expect(hint!.length, `${name} hint non-trivial`).toBeGreaterThan(10);
    }
  });
});
