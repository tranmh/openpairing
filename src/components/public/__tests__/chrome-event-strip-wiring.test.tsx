/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

/**
 * Review F5: PublicTournamentChrome's wiring of the shared event strip —
 * the [slug base, id base] alias pair and the per-sibling games/photos flags
 * must actually reach each sibling's `paths`.
 */

const mockRoundFindMany = vi.fn();
const mockImageGroupBy = vi.fn();
// The planned rounds of a tournament in setup: not under test here.
vi.mock("@/lib/load-planned-rounds", () => ({ loadPlannedRounds: async () => null }));
vi.mock("@/lib/db", () => ({
  db: {
    tournamentImage: {
      findFirst: async () => null,
      count: async () => 0,
      groupBy: (...a: unknown[]) => mockImageGroupBy(...a),
    },
    round: { findMany: (...a: unknown[]) => mockRoundFindMany(...a) },
    // No knockout stage anywhere (hasKnockoutBracket, loadPublicSiblingFlags).
    hallPlan: { findUnique: async () => null },
    stage: { count: async () => 0, findMany: async () => [] },
  },
}));
vi.mock("@/lib/images/service", () => ({ imageFilePath: () => "/img" }));

import { PublicTournamentChrome } from "../public-tournament-chrome";
import { EventSiblingStrip } from "@/components/event/event-sibling-strip";

type StripProps = React.ComponentProps<typeof EventSiblingStrip>;

function findStrip(node: unknown): ReactElement<StripProps> | null {
  if (node == null || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findStrip(n);
      if (hit) return hit;
    }
    return null;
  }
  const el = node as ReactElement<{ children?: unknown }>;
  if (el.type === EventSiblingStrip) return el as unknown as ReactElement<StripProps>;
  return findStrip(el.props?.children);
}

const tournament = {
  id: "t-swiss",
  name: "Swiss Open",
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

const siblings = [
  { id: "t-swiss", name: "Swiss Open", publicSlug: "swiss-open", type: "SWISS", registrationOpen: false },
  { id: "t-ko", name: "KO Cup", publicSlug: null, type: "KNOCKOUT", registrationOpen: true },
  { id: "t-rr", name: "RR Masters", publicSlug: "rr", type: "ROUND_ROBIN", registrationOpen: false },
];

beforeEach(() => {
  vi.clearAllMocks();
  // KO sibling has broadcast games, RR sibling has a photo gallery.
  mockRoundFindMany.mockResolvedValue([{ tournamentId: "t-ko" }]);
  mockImageGroupBy.mockResolvedValue([{ tournamentId: "t-rr" }]);
});

async function strip(event: Parameters<typeof PublicTournamentChrome>[0]["event"]) {
  const out = await PublicTournamentChrome({
    basePath: "/public/tournaments/swiss-open",
    activeTab: "pairings",
    tournament,
    event,
  });
  return findStrip(out);
}

describe("PublicTournamentChrome → EventSiblingStrip wiring", () => {
  it("passes both the slug base and the id base as current aliases", async () => {
    const s = await strip({ name: "Fest", slug: "fest", siblings, currentTournamentId: "t-swiss" });
    expect(s).not.toBeNull();
    expect(s!.props.currentBase).toEqual([
      "/public/tournaments/swiss-open",
      "/public/tournaments/t-swiss",
    ]);
    expect(s!.props.currentId).toBe("t-swiss");
    expect(s!.props.eventHref).toBe("/public/events/fest");
  });

  it("gives each sibling its public base and the paths its own flags allow", async () => {
    const s = await strip({ name: "Fest", slug: "fest", siblings, currentTournamentId: "t-swiss" });
    const byId = Object.fromEntries(s!.props.siblings.map((x) => [x.id, x]));

    expect(byId["t-swiss"].base).toBe("/public/tournaments/swiss-open");
    expect(byId["t-ko"].base).toBe("/public/tournaments/t-ko"); // no slug → id
    expect(byId["t-rr"].base).toBe("/public/tournaments/rr");

    // KO: bracket not crosstable; broadcast flag → games; registration → register.
    expect(byId["t-ko"].paths).toEqual(expect.arrayContaining(["/bracket", "/games", "/register"]));
    expect(byId["t-ko"].paths).not.toContain("/crosstable");
    expect(byId["t-ko"].paths).not.toContain("/photos");
    // RR: gallery flag → photos; no games / register / bracket.
    expect(byId["t-rr"].paths).toEqual(expect.arrayContaining(["/crosstable", "/photos"]));
    for (const p of ["/games", "/register", "/bracket"]) expect(byId["t-rr"].paths).not.toContain(p);
    // Swiss: none of the optional tabs.
    for (const p of ["/games", "/photos", "/register", "/bracket"]) {
      expect(byId["t-swiss"].paths).not.toContain(p);
    }

    // Flags were loaded once, for exactly these siblings.
    expect(mockRoundFindMany).toHaveBeenCalledTimes(1);
    expect(mockRoundFindMany.mock.calls[0][0].where.tournamentId).toEqual({
      in: ["t-swiss", "t-ko", "t-rr"],
    });
  });

  it("skips the flag queries when there is no other sibling", async () => {
    await strip({ name: "Fest", slug: "fest", siblings: [siblings[0]], currentTournamentId: "t-swiss" });
    expect(mockRoundFindMany).not.toHaveBeenCalled();
    expect(mockImageGroupBy).not.toHaveBeenCalled();
  });

  it("renders no strip for a standalone tournament", async () => {
    expect(await strip(null)).toBeNull();
  });
});
