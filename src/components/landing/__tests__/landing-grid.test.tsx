import { describe, it, expect, vi } from "vitest";
import { LandingGrid } from "../landing-grid";
import { TournamentCard } from "../tournament-card";
import { PaginationControls } from "@/components/ui/pagination-controls";
import type { PublicTournament } from "@/lib/landing/types";

/**
 * LandingGrid had zero coverage. TournamentCard uses a real hook
 * (useSavedTournaments) internally, so — like RatingHistoryChart/Link
 * elsewhere in this batch — it's left opaque (never invoked) here; only its
 * declared props are inspected. PaginationControls is only
 * useTranslations-based and is likewise left opaque for prop inspection.
 */
interface ReactEl<P = Record<string, unknown>> {
  type: unknown;
  props: P;
}

function isOpaque(type: unknown): boolean {
  return type === TournamentCard || type === PaginationControls;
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

const t = (over: Partial<PublicTournament> = {}): PublicTournament =>
  ({
    id: "t1",
    name: "T",
    type: "SWISS",
    status: "SETUP",
    dateFrom: "2026-01-01",
    dateTo: "2026-01-01",
    playerCount: 10,
    rounds: 5,
    publicSlug: "t",
    ...over,
  }) as PublicTournament;

describe("LandingGrid — empty state", () => {
  it("shows the no-results empty state when there are no items and not loading", () => {
    const out = LandingGrid({ items: [], total: 0, page: 1, pageSize: 20, onPageChange: vi.fn() });
    expect(textOf(out)).toContain("landing.noResults");
  });

  it("does NOT show the empty state while loading, even with zero items (avoids an empty-state flash)", () => {
    const out = LandingGrid({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      onPageChange: vi.fn(),
      loading: true,
    });
    expect(textOf(out)).not.toContain("landing.noResults");
  });
});

describe("LandingGrid — populated grid", () => {
  it("renders one TournamentCard per item, each fed its own tournament data", () => {
    const items = [t({ id: "a" }), t({ id: "b" })];
    const out = LandingGrid({ items, total: 2, page: 1, pageSize: 20, onPageChange: vi.fn() });
    const cards = findAll(out, TournamentCard) as ReactEl<{ tournament: PublicTournament }>[];
    expect(cards).toHaveLength(2);
    expect(cards.map((c) => c.props.tournament.id)).toEqual(["a", "b"]);
  });

  it("only renders pagination controls when total exceeds pageSize", () => {
    const items = [t()];
    const under = LandingGrid({ items, total: 5, page: 1, pageSize: 20, onPageChange: vi.fn() });
    expect(findAll(under, PaginationControls)).toHaveLength(0);

    const over = LandingGrid({ items, total: 50, page: 1, pageSize: 20, onPageChange: vi.fn() });
    const pagination = findAll(over, PaginationControls) as ReactEl<{
      page: number;
      pageSize: number;
      total: number;
    }>[];
    expect(pagination).toHaveLength(1);
    expect(pagination[0]!.props).toMatchObject({ page: 1, pageSize: 20, total: 50 });
  });

  it("dims and disables pointer events on the grid while loading, without hiding existing items", () => {
    const items = [t()];
    const out = LandingGrid({
      items,
      total: 1,
      page: 1,
      pageSize: 20,
      onPageChange: vi.fn(),
      loading: true,
    }) as ReactEl<{
      children: [ReactEl<{ style: { opacity: number; pointerEvents: string }; "aria-busy": boolean }>, unknown];
    }>;
    const gridDiv = out.props.children[0];
    expect(gridDiv.props.style.opacity).toBe(0.6);
    expect(gridDiv.props.style.pointerEvents).toBe("none");
    expect(gridDiv.props["aria-busy"]).toBe(true);
  });
});
