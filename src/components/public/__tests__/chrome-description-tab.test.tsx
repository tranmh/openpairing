/// <reference types="vitest/globals" />
import { describe, it, expect, vi } from "vitest";
import type { ReactElement } from "react";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";

/**
 * Bug 2 — the public tournament page rendered TWO nav strips (the chrome tabs
 * + a separate StandingsSubTabs). The fix folds "Beschreibung" into the single
 * chrome nav and deletes StandingsSubTabs.
 *
 * Behavioural since the tab set moved into getPublicTabs (also used for the
 * event sibling pills): the builder's output and the chrome's rendered tab
 * row are asserted, not source text. The page half (activeTab for
 * ?view=description, no StandingsSubTabs) is driven through the page in
 * src/app/public/tournaments/[slugOrId]/__tests__/description-view.test.tsx.
 */

// The planned rounds of a tournament in setup: not under test here.
vi.mock("@/lib/load-planned-rounds", () => ({ loadPlannedRounds: async () => null }));
vi.mock("@/lib/db", () => ({
  db: {
    tournamentImage: { findFirst: async () => null, count: async () => 0 },
    // hasKnockoutBracket: no knockout stage.
    hallPlan: { findUnique: async () => null },
    stage: { count: async () => 0 },
  },
}));
vi.mock("@/lib/images/service", () => ({ imageFilePath: () => "/img" }));

import { getPublicTabs } from "@/lib/public/public-tabs";
import { PublicTournamentChrome, type ChromeTab } from "../public-tournament-chrome";

const BASE = "/public/tournaments/spring";

const baseInput = {
  type: "SWISS",
  registrationOpen: false,
  hasBroadcastGames: false,
  hasPhotos: false,
};

const tournament = {
  id: "t1",
  name: "Spring",
  type: "SWISS" as const,
  status: "SETUP",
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
};

/** href list of the chrome's tab row (role="tab" links). */
function tabHrefs(node: unknown, out: string[] = []): string[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => tabHrefs(n, out));
    return out;
  }
  const el = node as ReactElement<{ children?: unknown; role?: string; href?: string }>;
  if (el.props?.role === "tab" && el.props.href) out.push(el.props.href);
  tabHrefs(el.props?.children, out);
  return out;
}

describe("chrome folds in the Beschreibung tab", () => {
  it("getPublicTabs puts a description tab first only when a body exists", () => {
    const withDesc = getPublicTabs({ ...baseInput, hasDescription: true });
    expect(withDesc[0]).toEqual({ key: "description", suffix: "?view=description" });
    expect(withDesc[1].key).toBe("standings");

    const without = getPublicTabs({ ...baseInput, hasDescription: false });
    expect(without.map((t) => t.key)).not.toContain("description");
    expect(without[0].key).toBe("standings");
  });

  it("the rendered chrome shows the description tab (locale fallback) → ?view=description", async () => {
    // Locale is mocked to "en"; only the DE body exists → fallback applies.
    const out = await PublicTournamentChrome({
      basePath: BASE,
      activeTab: "standings",
      tournament: { ...tournament, descriptionDe: "<p>Hallo</p>", descriptionEn: null },
    });
    const hrefs = tabHrefs(out);
    expect(hrefs[0]).toBe(`${BASE}?view=description`);
    expect(hrefs[1]).toBe(BASE);
  });

  it("the rendered chrome omits the tab for an empty / whitespace body", async () => {
    const out = await PublicTournamentChrome({
      basePath: BASE,
      activeTab: "standings",
      tournament: { ...tournament, descriptionDe: "   ", descriptionEn: null },
    });
    expect(tabHrefs(out)).not.toContain(`${BASE}?view=description`);
    expect(tabHrefs(out)[0]).toBe(BASE);
  });

  it("the chrome's tab row is exactly getPublicTabs' output", async () => {
    const ko = { ...tournament, type: "KNOCKOUT" as const, registrationOpen: true };
    const out = await PublicTournamentChrome({
      basePath: BASE,
      activeTab: "standings",
      tournament: { ...ko, descriptionEn: "<p>Hi</p>" },
      hasBroadcastGames: true,
    });
    const expected = getPublicTabs({
      type: "KNOCKOUT",
      registrationOpen: true,
      hasBroadcastGames: true,
      hasPhotos: false,
      hasDescription: true,
    }).map((t) => `${BASE}${t.suffix}`);
    expect(tabHrefs(out)).toEqual(expected);
  });

  it("'description' is a valid ChromeTab", () => {
    const tab: ChromeTab = "description"; // compile-time check (tsc)
    expect(tab).toBe("description");
  });

  it("publicNav.description exists in DE + EN", () => {
    expect((de as unknown as Record<string, Record<string, string>>).publicNav.description).toBeTruthy();
    expect((en as unknown as Record<string, Record<string, string>>).publicNav.description).toBeTruthy();
  });
});
