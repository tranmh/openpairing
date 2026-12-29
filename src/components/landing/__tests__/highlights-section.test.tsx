import { describe, it, expect } from "vitest";
import { HighlightsSection } from "../highlights-section";
import type { LandingHighlight } from "@/lib/landing/types";

// HighlightsSection had zero coverage. Hook-free at every level (only
// useTranslations, globally mocked) — safe direct-call, same technique as
// the former dwz-cell test (DwzCell was deleted as dead code).
interface ReactEl<P = Record<string, unknown>> {
  type: unknown;
  props: P;
}

function textOf(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  const el = node as ReactEl;
  if (typeof el.type === "function") {
    return textOf((el.type as (p: unknown) => unknown)(el.props ?? {}));
  }
  return textOf((el.props as { children?: unknown } | undefined)?.children);
}

function findLinks(node: unknown, out: ReactEl<{ href: string }>[] = []): ReactEl<{ href: string }>[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => findLinks(n, out));
    return out;
  }
  const el = node as ReactEl<{ href?: string; children?: unknown }>;
  if (!("props" in el)) return out;
  if (typeof el.props?.href === "string") out.push(el as ReactEl<{ href: string }>);
  if (typeof el.type === "function") {
    findLinks((el.type as (p: unknown) => unknown)(el.props ?? {}), out);
  } else {
    findLinks(el.props?.children, out);
  }
  return out;
}

const highlight = (over: Partial<LandingHighlight> = {}): LandingHighlight => ({
  id: "h1",
  type: "STREAK_3",
  payload: {},
  playerName: "Alice",
  tournamentName: "Spring Open",
  publicSlug: "spring-open",
  at: "2026-01-01T00:00:00Z",
  ...over,
});

describe("HighlightsSection", () => {
  it("shows the empty-state message when there are no highlights", () => {
    const out = HighlightsSection({ items: [] });
    expect(textOf(out)).toContain("landing.highlightsEmpty");
  });

  it("renders a row per highlight with the player name visible", () => {
    const out = HighlightsSection({
      items: [highlight({ id: "a", playerName: "Alice" }), highlight({ id: "b", playerName: "Bob" })],
    });
    const text = textOf(out);
    expect(text).toContain("Alice");
    expect(text).toContain("Bob");
  });

  it("links to the tournament's public page when publicSlug is present", () => {
    const out = HighlightsSection({ items: [highlight({ publicSlug: "spring-open" })] });
    const links = findLinks(out);
    expect(links.some((l) => l.props.href === "/public/tournaments/spring-open")).toBe(true);
  });

  it("falls back to a dead '#' href when publicSlug is null (tournament not publicly linkable)", () => {
    const out = HighlightsSection({ items: [highlight({ publicSlug: null })] });
    const links = findLinks(out);
    expect(links.some((l) => l.props.href === "#")).toBe(true);
  });

  it("uses each highlight type's own icon from HIGHLIGHT_META (not a shared default)", () => {
    const streakText = textOf(HighlightsSection({ items: [highlight({ type: "STREAK_5" })] }));
    expect(streakText).toContain("🔥🔥");
    const comebackText = textOf(HighlightsSection({ items: [highlight({ type: "COMEBACK" })] }));
    expect(comebackText).toContain("↩️");
  });
});
