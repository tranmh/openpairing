import { describe, it, expect, vi, beforeEach } from "vitest";
import Link from "next/link";

// LandingHero had zero coverage. It's an async server component
// (getTranslations, mocked in src/test/setup-intl.ts) that queries
// @/lib/db directly — mocked here the same way tournament-meta.test.ts
// mocks db.tournament.findFirst. Its three nested board-grid components
// (Hero/HeroArt/RoundChips) are all hook-free (already direct-call
// tested in board-grid-components.test.tsx), so they're safe to
// auto-invoke here too; only next/link's Link (real hooks) is left opaque.
const mockFindFirst = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    tournament: { findFirst: (...a: unknown[]) => mockFindFirst(...a) } },
}));
// What is live is decided by src/lib/public/live-status.ts (own tests).
const mockLiveIds = vi.fn();
vi.mock("@/lib/public/load-live", () => ({
  loadLiveTournamentIds: (...a: unknown[]) => mockLiveIds(...a),
}));

import { ALL_STAGES_COMPLETED } from "@/lib/main-tournament/where";
import { LandingHero } from "../landing-hero";

interface ReactEl<P = Record<string, unknown>> {
  type: unknown;
  props: P;
}

function isOpaque(type: unknown): boolean {
  return type === Link;
}

function textOf(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  const el = node as ReactEl;
  if (!el || typeof el !== "object" || !("props" in el)) return "";
  if (typeof el.type === "function" && !isOpaque(el.type)) {
    return textOf((el.type as (p: unknown) => unknown)(el.props ?? {}));
  }
  return textOf((el.props as { children?: unknown } | undefined)?.children);
}

function findAll(node: unknown, type: unknown, out: ReactEl[] = []): ReactEl[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => findAll(n, type, out));
    return out;
  }
  const el = node as ReactEl;
  if (!("props" in el)) return out;
  if (el.type === type) out.push(el);
  if (!isOpaque(el.type) && typeof el.type === "function") {
    findAll((el.type as (p: unknown) => unknown)(el.props ?? {}), type, out);
  } else {
    findAll((el.props as { children?: unknown })?.children, type, out);
  }
  return out;
}

const baseFeatured = {
  id: "t1",
  name: "Spring Open",
  type: "SWISS",
  status: "IN_PROGRESS",
  location: "Zurich",
  dateFrom: new Date("2026-04-01"),
  dateTo: new Date("2026-04-03"),
  rounds: 7,
  publicSlug: "spring-open",
  organizer: "Chess Club X",
  _count: { players: 42 },
  roundsList: [
    { roundNumber: 1, status: "COMPLETED" },
    { roundNumber: 2, status: "COMPLETED" },
    { roundNumber: 3, status: "PAIRED" },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  mockFindFirst.mockResolvedValue(null);
  mockLiveIds.mockResolvedValue(new Set(["t1"]));
});

describe("LandingHero — no featured tournament", () => {
  it("shows the organize-your-own CTA when there is nothing live, upcoming, or completed", async () => {
    mockLiveIds.mockResolvedValue(new Set());
    const out = await LandingHero({ totalTournaments: 0 });
    const text = textOf(out);
    expect(text).toContain("landing.beTheFirstTitle");
    expect(text).toContain("landing.organizeNextCta");
    // Straight to the form — signed-in users must not see /login again.
    const hrefs = findAll(out, Link).map((l) => (l.props as { href: string }).href);
    expect(hrefs).toContain("/tournaments/new");
    expect(hrefs).not.toContain("/login");
  });
});

describe("LandingHero — which tournament", () => {
  const where = (call: number) => mockFindFirst.mock.calls[call][0].where;

  it("shows the live tournament with the most players first", async () => {
    mockFindFirst.mockResolvedValueOnce(baseFeatured);
    const text = textOf(await LandingHero({ totalTournaments: 1 }));
    expect(text).toContain("Spring Open");
    expect(text).toContain("landing.liveNow");
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
    expect(where(0)).toEqual({ visibility: "PUBLISHED", isTestCopy: false, followUpOf: { is: null }, id: { in: ["t1"] } });
  });

  it("without a live one shows the next tournament to start, labelled as such", async () => {
    mockLiveIds.mockResolvedValue(new Set());
    mockFindFirst.mockResolvedValueOnce({ ...baseFeatured, status: "SETUP", roundsList: [] });
    const text = textOf(await LandingHero({ totalTournaments: 1 }));
    expect(where(0)).toMatchObject({ visibility: "PUBLISHED", status: "SETUP", dateFrom: { gte: expect.any(Date) } });
    expect(text).toContain("landing.heroUpcoming");
    expect(text).not.toContain("landing.liveNow");
  });

  it("else the one finished last", async () => {
    mockLiveIds.mockResolvedValue(new Set());
    mockFindFirst.mockResolvedValueOnce(null);
    mockFindFirst.mockResolvedValueOnce({ ...baseFeatured, status: "COMPLETED" });
    const text = textOf(await LandingHero({ totalTournaments: 1 }));
    expect(where(1)).toEqual({ visibility: "PUBLISHED", isTestCopy: false, followUpOf: { is: null }, ...ALL_STAGES_COMPLETED });
    expect(text).toContain("landing.heroFinished");
    expect(text).not.toContain("landing.liveNow");
  });

  it("a running tournament that is not live never says \"live\"", async () => {
    mockLiveIds.mockResolvedValue(new Set());
    mockFindFirst.mockResolvedValueOnce(null);
    mockFindFirst.mockResolvedValueOnce(null);
    mockFindFirst.mockResolvedValueOnce(baseFeatured);
    const text = textOf(await LandingHero({ totalTournaments: 1 }));
    expect(text).toContain("tournament.statusInProgress");
    expect(text).not.toContain("landing.liveNow");
  });
});

describe("LandingHero — live tournament details", () => {
  const chips = async (out: unknown) =>
    findAll(out, (await import("@/components/board-grid/round-chips")).RoundChips)[0]!.props;

  it("tells the paired round from the completed rounds", async () => {
    mockFindFirst.mockResolvedValueOnce(baseFeatured);
    const out = await LandingHero({ totalTournaments: 1 });
    expect(textOf(out)).toContain("landing.roundPaired");
    expect(textOf(out)).toContain("landing.roundsCompleted");
    expect(await chips(out)).toMatchObject({ total: 7, played: 2, current: 3 });
  });

  it("names no paired round while the next one is not paired", async () => {
    mockFindFirst.mockResolvedValueOnce({ ...baseFeatured, roundsList: baseFeatured.roundsList.slice(0, 2) });
    const out = await LandingHero({ totalTournaments: 1 });
    expect(textOf(out)).not.toContain("landing.roundPaired");
    expect(await chips(out)).toMatchObject({ played: 2, current: undefined });
  });

  it("omits the location line when the tournament has none", async () => {
    mockFindFirst.mockResolvedValueOnce({ ...baseFeatured, location: null });
    const out = await LandingHero({ totalTournaments: 1 });
    expect(textOf(out)).not.toContain("landing.heroMetaLocation");
  });

  it("formats a same-day date range as a single date (no en-dash range)", async () => {
    mockFindFirst.mockResolvedValueOnce({
      ...baseFeatured,
      dateFrom: new Date("2026-04-01"),
      dateTo: new Date("2026-04-01"),
    });
    const out = await LandingHero({ totalTournaments: 1 });
    expect(textOf(out)).not.toContain("–");
  });

  it("formats a multi-day date range with an en-dash separator", async () => {
    mockFindFirst.mockResolvedValueOnce({
      ...baseFeatured,
      dateFrom: new Date("2026-04-01"),
      dateTo: new Date("2026-04-05"),
    });
    const out = await LandingHero({ totalTournaments: 1 });
    expect(textOf(out)).toContain("–");
  });

  it("uses the tournament's own publicSlug for the view links, falling back to id when absent", async () => {
    mockFindFirst.mockResolvedValueOnce({ ...baseFeatured, publicSlug: null });
    const out = await LandingHero({ totalTournaments: 1 });
    const links = findAll(out, Link) as ReactEl<{ href: string }>[];
    expect(links.some((l) => l.props.href === "/public/tournaments/t1")).toBe(true);
  });
});
