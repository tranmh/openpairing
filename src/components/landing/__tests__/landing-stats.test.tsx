import { describe, it, expect } from "vitest";
import { LandingStats } from "../landing-stats";
import { AnimatedStatNumber } from "../animated-stat-number";
import { TournamentsSparkline } from "../tournaments-sparkline";
import type { PublicStats, TournamentTimeseriesPoint } from "@/lib/landing/types";

/**
 * LandingStats (async server component) had zero coverage. Both
 * AnimatedStatNumber (useCountUp) and TournamentsSparkline
 * (useReducedMotion) use real hooks, so — same pattern as
 * player-detail-view.test.tsx / landing-grid.test.tsx elsewhere in this
 * batch — they're left opaque and only their props are inspected.
 */
interface ReactEl<P = Record<string, unknown>> {
  type: unknown;
  props: P;
}

function isOpaque(type: unknown): boolean {
  return type === AnimatedStatNumber || type === TournamentsSparkline;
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

const stats = (over: Partial<PublicStats> = {}): PublicStats =>
  ({
    totalTournaments: 100,
    totalPlayers: 5000,
    totalGames: 20000,
    biggest: null,
    mostActiveOrganizer: null,
    ...over,
  }) as PublicStats;

const timeseries: TournamentTimeseriesPoint[] = [{ date: "2026-01-01", count: 1 }] as never;

describe("LandingStats — 4th tile priority", () => {
  it("shows the biggest-tournament tile when stats.biggest is present", async () => {
    const out = await LandingStats({
      stats: stats({ biggest: { name: "Mega Open", playerCount: 300 } as never }),
      timeseries,
    });
    expect(textOf(out)).toContain("Mega Open");
  });

  it("falls back to the most-active-organizer tile when there is no biggest tournament", async () => {
    const out = await LandingStats({
      stats: stats({ mostActiveOrganizer: { name: "Club X", count: 12 } as never }),
      timeseries,
    });
    const text = textOf(out);
    expect(text).toContain("Club X");
    expect(text).toContain("12");
  });

  it("shows an em dash when neither biggest nor mostActiveOrganizer is available", async () => {
    const out = await LandingStats({ stats: stats(), timeseries });
    expect(textOf(out)).toContain("—");
  });
});

describe("LandingStats — numeric tiles feed AnimatedStatNumber, not raw text", () => {
  it("the first three tiles are all numeric (AnimatedStatNumber), the 4th is not", async () => {
    const out = await LandingStats({ stats: stats(), timeseries });
    const numbers = findAll(out, AnimatedStatNumber) as ReactEl<{ value: number }>[];
    expect(numbers).toHaveLength(3);
    expect(numbers.map((n) => n.props.value)).toEqual([100, 5000, 20000]);
  });
});

describe("LandingStats — sparkline", () => {
  it("passes the timeseries points straight through to TournamentsSparkline", async () => {
    const out = await LandingStats({ stats: stats(), timeseries });
    const sparklines = findAll(out, TournamentsSparkline) as ReactEl<{
      points: TournamentTimeseriesPoint[];
    }>[];
    expect(sparklines).toHaveLength(1);
    expect(sparklines[0]!.props.points).toBe(timeseries);
  });
});
