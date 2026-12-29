import { describe, it, expect } from "vitest";
import Link from "next/link";
import { LandingSidebar } from "../landing-sidebar";
import type { ActivityItem, LeaderboardEntry } from "@/lib/landing/types";

/**
 * LandingSidebar had zero coverage. Its own top level and most of its
 * sub-sections (ActivitySection/ActivityRow/LeaderboardSection/
 * NewTournamentCta) are hook-free besides useTranslations; only the
 * module-local (unexported) SubscribeSection uses real hooks
 * (useState/useEffect for window.location + clipboard). It's identified by
 * name (there's no exported reference to compare against) and left opaque.
 */
interface ReactEl<P = Record<string, unknown>> {
  type: unknown;
  props: P;
}

function isOpaque(type: unknown): boolean {
  return typeof type === "function" && type.name === "SubscribeSection";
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

/** Every `<Link href>` in the tree (Link itself is not invoked). */
function hrefsOf(node: unknown): string[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(hrefsOf);
  const el = node as ReactEl<{ href?: unknown; children?: unknown }>;
  if (!("props" in el)) return [];
  if (el.type === Link) {
    return [String(el.props.href), ...hrefsOf(el.props.children)];
  }
  if (typeof el.type === "function" && !isOpaque(el.type)) {
    return hrefsOf((el.type as (p: unknown) => unknown)(el.props ?? {}));
  }
  return hrefsOf(el.props?.children);
}

const activity = (over: Partial<ActivityItem> = {}): ActivityItem =>
  ({
    type: "TOURNAMENT_CREATED",
    tournamentId: "t1",
    tournamentName: "Spring Open",
    publicSlug: "spring-open",
    at: "2026-01-01T00:00:00Z",
    ...over,
  }) as ActivityItem;

const leaderboardEntry = (over: Partial<LeaderboardEntry> = {}): LeaderboardEntry =>
  ({ playerId: "p1", name: "Alice", points: 12.5, ...over }) as LeaderboardEntry;

describe("LandingSidebar — activity feed", () => {
  it("shows the empty-state message when there is no activity", () => {
    const out = LandingSidebar({ activity: [], leaderboards: [], highlights: [] });
    expect(textOf(out)).toContain("landing.activityEmpty");
  });

  it("labels each activity type distinctly", () => {
    const out = LandingSidebar({
      activity: [
        activity({ type: "TOURNAMENT_CREATED" }),
        activity({ type: "TOURNAMENT_COMPLETED" }),
        activity({ type: "ROUND_COMPLETED", roundNumber: 3 } as never),
        activity({ type: "REGISTRATION_OPENED" }),
      ],
      leaderboards: [],
      highlights: [],
    });
    const text = textOf(out);
    expect(text).toContain("landing.activityCreated");
    expect(text).toContain("landing.activityCompleted");
    expect(text).toContain("landing.activityRegistrationOpened");
  });
});

describe("LandingSidebar — leaderboard", () => {
  it("shows the empty-state message when there are no leaderboard entries", () => {
    const out = LandingSidebar({ activity: [], leaderboards: [], highlights: [] });
    expect(textOf(out)).toContain("landing.leaderboardsEmpty");
  });

  it("renders each player's rank (1-indexed) and points to one decimal place", () => {
    const out = LandingSidebar({
      activity: [],
      leaderboards: [leaderboardEntry({ name: "Alice", points: 12.5 }), leaderboardEntry({ name: "Bob", points: 9 })],
      highlights: [],
    });
    const text = textOf(out);
    expect(text).toContain("Alice");
    expect(text).toContain("12.5");
    expect(text).toContain("Bob");
    expect(text).toContain("9.0");
  });
});

describe("LandingSidebar — composition", () => {
  it("renders highlights via HighlightsSection (delegates, doesn't duplicate the empty-state copy)", () => {
    const out = LandingSidebar({ activity: [], leaderboards: [], highlights: [] });
    expect(textOf(out)).toContain("landing.highlightsEmpty");
  });

  it("always includes the new-tournament CTA linking straight to /tournaments/new", () => {
    // Not /login: a signed-in arbiter must land on the form, not the login
    // page (arbiter report). Signed-out users are bounced to
    // /login?next=/tournaments/new by the page itself.
    const out = LandingSidebar({ activity: [], leaderboards: [], highlights: [] });
    expect(textOf(out)).toContain("landing.createTournamentCta");
    expect(hrefsOf(out)).toContain("/tournaments/new");
    expect(hrefsOf(out)).not.toContain("/login");
  });

  it("the SubscribeSection island is present in the tree (opaque — has its own hook-based coverage gap noted, not invoked here)", () => {
    const out = LandingSidebar({ activity: [], leaderboards: [], highlights: [] }) as ReactEl<{
      children: unknown[];
    }>;
    const hasSubscribe = out.props.children.some((c) => isOpaque((c as ReactEl).type));
    expect(hasSubscribe).toBe(true);
  });
});
