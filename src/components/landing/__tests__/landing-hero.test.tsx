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
  db: { tournament: { findFirst: (...a: unknown[]) => mockFindFirst(...a) } },
}));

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
  roundsList: [{ id: "r1" }, { id: "r2" }],
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("LandingHero — no featured tournament", () => {
  it("shows the organize-your-own CTA when there is nothing live, upcoming, or completed", async () => {
    mockFindFirst.mockResolvedValueOnce(null); // live
    mockFindFirst.mockResolvedValueOnce(null); // upcoming
    mockFindFirst.mockResolvedValueOnce(null); // completed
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

describe("LandingHero — pickFeatured priority ladder", () => {
  it("prefers an IN_PROGRESS tournament (by player count) over anything else", async () => {
    mockFindFirst.mockResolvedValueOnce(baseFeatured);
    const out = await LandingHero({ totalTournaments: 1 });
    expect(textOf(out)).toContain("Spring Open");
    // Only the first findFirst call (live) should have been needed.
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
    expect(mockFindFirst.mock.calls[0][0].where).toEqual({ status: "IN_PROGRESS" });
  });

  it("falls back to the nearest upcoming SETUP tournament with registration open", async () => {
    mockFindFirst.mockResolvedValueOnce(null); // no live
    mockFindFirst.mockResolvedValueOnce({
      ...baseFeatured,
      status: "SETUP",
      roundsList: [],
    });
    const out = await LandingHero({ totalTournaments: 1 });
    expect(mockFindFirst.mock.calls[1][0].where).toEqual({
      status: "SETUP",
      registrationOpen: true,
    });
    expect(textOf(out)).toContain("Spring Open");
  });

  it("falls back to the most recently completed tournament as a last resort", async () => {
    mockFindFirst.mockResolvedValueOnce(null); // no live
    mockFindFirst.mockResolvedValueOnce(null); // no upcoming
    mockFindFirst.mockResolvedValueOnce({
      ...baseFeatured,
      status: "COMPLETED",
      roundsList: [{ id: "r1" }, { id: "r2" }, { id: "r3" }],
    });
    const out = await LandingHero({ totalTournaments: 1 });
    expect(mockFindFirst).toHaveBeenCalledTimes(3);
    expect(mockFindFirst.mock.calls[2][0].where).toEqual({ status: "COMPLETED" });
    expect(textOf(out)).toContain("tournament.statusCompleted");
  });
});

describe("LandingHero — live tournament details", () => {
  it("shows the pulsing 'live now' kicker and round progress only when status is IN_PROGRESS", async () => {
    mockFindFirst.mockResolvedValueOnce(baseFeatured);
    const out = await LandingHero({ totalTournaments: 1 });
    const text = textOf(out);
    expect(text).toContain("landing.liveNow");
    expect(text).toContain("landing.heroMetaPhase");
    // playedRounds = roundsList.length = 2
    expect(text).toContain("2 / 7");
  });

  it("passes played/total/current to RoundChips consistently with the displayed count", async () => {
    mockFindFirst.mockResolvedValueOnce(baseFeatured);
    const out = await LandingHero({ totalTournaments: 1 });
    const roundsChipsProps = findAll(out, (await import("@/components/board-grid/round-chips")).RoundChips);
    expect(roundsChipsProps).toHaveLength(1);
    expect(roundsChipsProps[0]!.props).toMatchObject({ total: 7, played: 2, current: 3 });
  });

  it("does not show the live kicker or round-progress bar for a non-live (SETUP/COMPLETED) featured tournament", async () => {
    mockFindFirst.mockResolvedValueOnce({ ...baseFeatured, status: "SETUP" });
    const out = await LandingHero({ totalTournaments: 1 });
    const text = textOf(out);
    expect(text).not.toContain("landing.liveNow");
    expect(text).not.toContain("landing.heroMetaPhase");
    expect(text).toContain("tournament.statusSetup");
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
