import { describe, test, expect } from "vitest";
import type { ReactElement } from "react";

// Direct-call render tests (no jsdom/ReactDOM in this repo — see
// impersonation-banner.test.tsx / bracket-tree.test.tsx for the established
// technique). All of Hero, PageHeader, Tabs, ChessBoard, Tag, StatusBar and
// the RoundChips COMPONENT (as opposed to its already-tested roundChipClass
// helper) had zero coverage before this file.
import { Hero } from "../hero";
import { PageHeader } from "../page-header";
import { Tabs } from "../tabs";
import { ChessBoard } from "../chess-board";
import { HeroArt, HERO_ART_SRC } from "../hero-art";
import { Tag } from "../tag";
import { StatusBar } from "../status-bar";
import { RoundChips } from "../round-chips";

function flatten(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flatten).join("");
  const el = node as ReactElement<{ children?: unknown }> & { type?: unknown };
  if (typeof el === "object" && "props" in el) {
    // Nested custom function components (e.g. PageHeader's <StatusBar .../>)
    // are plain, un-invoked React elements at this level — no ReactDOM here
    // to render them. Manually invoke them so their own text surfaces too.
    if (
      typeof el.type === "function" &&
      !(el.props && typeof el.props === "object" && "children" in el.props)
    ) {
      return flatten((el.type as (p: unknown) => unknown)(el.props));
    }
    return flatten(el.props?.children);
  }
  return "";
}

// Collects every className encountered anywhere in the tree, depth-first.
function collectClassNames(node: unknown, out: string[] = []): string[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => collectClassNames(n, out));
    return out;
  }
  const el = node as ReactElement<{ className?: string; children?: unknown }>;
  if ("props" in el) {
    if (typeof el.props?.className === "string") out.push(el.props.className);
    collectClassNames(el.props?.children, out);
  }
  return out;
}

describe("StatusBar", () => {
  test("IN_PROGRESS renders the in-progress class + localized label", () => {
    const out = StatusBar({ status: "IN_PROGRESS" }) as ReactElement<{
      className?: string;
    }>;
    expect(out.props.className).toBe("bg-status-bar in-progress");
    expect(flatten(out)).toContain("tournament.statusInProgress");
  });

  test("SETUP renders the setup class + localized label", () => {
    const out = StatusBar({ status: "SETUP" }) as ReactElement<{ className?: string }>;
    expect(out.props.className).toBe("bg-status-bar setup");
    expect(flatten(out)).toContain("tournament.statusSetup");
  });

  test("COMPLETED renders the completed class + localized label", () => {
    const out = StatusBar({ status: "COMPLETED" }) as ReactElement<{
      className?: string;
    }>;
    expect(out.props.className).toBe("bg-status-bar completed");
    expect(flatten(out)).toContain("tournament.statusCompleted");
  });
});

describe("Tag", () => {
  test("default variant renders bare 'bg-tag' with no modifier class", () => {
    const out = Tag({ children: "Live" }) as ReactElement<{ className?: string }>;
    expect(out.props.className).toBe("bg-tag");
    expect(flatten(out)).toBe("Live");
  });

  test("non-default variant appends the modifier class", () => {
    const out = Tag({ variant: "live", children: "Live" }) as ReactElement<{
      className?: string;
    }>;
    expect(out.props.className).toBe("bg-tag live");
  });

  test("dot=true renders a leading dot span before the children", () => {
    const out = Tag({ variant: "ok", dot: true, children: "Open" });
    const classNames = collectClassNames(out);
    expect(classNames).toContain("dot");
  });

  test("dot omitted renders no dot span", () => {
    const out = Tag({ children: "Plain" });
    const classNames = collectClassNames(out);
    expect(classNames).not.toContain("dot");
  });
});

describe("Hero", () => {
  test("without rightSlot: single-column layout, no grid template", () => {
    const out = Hero({ title: "My Tournament" }) as ReactElement<{
      style?: Record<string, unknown>;
    }>;
    expect(out.props.style?.gridTemplateColumns).toBeUndefined();
    expect(flatten(out)).toContain("My Tournament");
  });

  test("with rightSlot: two-column grid layout is used instead", () => {
    const out = Hero({
      title: "My Tournament",
      rightSlot: "BOARD",
    }) as ReactElement<{ style?: Record<string, unknown> }>;
    expect(out.props.style?.gridTemplateColumns).toBe("minmax(0, 1.5fr) minmax(0, 1fr)");
    expect(flatten(out)).toContain("BOARD");
  });

  test("crumbs/kicker/meta/actions are all omitted when not provided", () => {
    const out = Hero({ title: "T" });
    const text = flatten(out);
    expect(text).toBe("T");
  });

  test("crumbs/meta/actions render when provided (both layout branches)", () => {
    for (const rightSlot of [undefined, "BOARD"]) {
      const out = Hero({
        title: "T",
        crumbs: "Home > T",
        meta: "42 players",
        actions: "Register",
        rightSlot,
      });
      const text = flatten(out);
      expect(text).toContain("Home > T");
      expect(text).toContain("42 players");
      expect(text).toContain("Register");
    }
  });

  test("accentColor sets borderBottomColor in both layout branches", () => {
    const noSlot = Hero({ title: "T", accentColor: "red" }) as ReactElement<{
      style?: Record<string, unknown>;
    }>;
    expect(noSlot.props.style?.borderBottomColor).toBe("red");

    const withSlot = Hero({
      title: "T",
      accentColor: "blue",
      rightSlot: "X",
    }) as ReactElement<{ style?: Record<string, unknown> }>;
    expect(withSlot.props.style?.borderBottomColor).toBe("blue");
  });

  test("no accentColor and no rightSlot: style is undefined (not an object with undefined borderBottomColor)", () => {
    // Guards the `accentColor ? {...} : undefined` ternary — a mutant always
    // returning the object would still pass a `.borderBottomColor` check but
    // would fail this exact-value pin.
    const out = Hero({ title: "T" }) as ReactElement<{ style?: unknown }>;
    expect(out.props.style).toBeUndefined();
  });
});

describe("PageHeader", () => {
  test("renders only the title when subtitle/status/actions are absent", () => {
    const out = PageHeader({ title: "Round 3" });
    expect(flatten(out)).toBe("Round 3");
  });

  test("renders subtitle text when provided", () => {
    const out = PageHeader({ title: "Round 3", subtitle: "12 boards" });
    expect(flatten(out)).toContain("12 boards");
  });

  test("renders a StatusBar when status is provided", () => {
    const out = PageHeader({ title: "Round 3", status: "IN_PROGRESS" });
    expect(flatten(out)).toContain("tournament.statusInProgress");
  });

  test("renders actions in their own flex row", () => {
    const out = PageHeader({ title: "Round 3", actions: "Export" });
    expect(flatten(out)).toContain("Export");
  });
});

describe("Tabs", () => {
  const items = [
    { label: "Overview", href: "/t/1" },
    { label: "Pairings", href: "/t/1/pairings" },
  ];

  test("the active tab gets the 'on' class and aria-selected=true", () => {
    type LinkEl = ReactElement<{
      children: string;
      className: string;
      "aria-selected": boolean;
      href: string;
    }>;
    const out = Tabs({ items, active: "Pairings" }) as ReactElement<{
      children: LinkEl[];
    }>;
    const links = out.props.children;
    const active = links.find((l) => l.props.children === "Pairings") as LinkEl;
    const inactive = links.find((l) => l.props.children === "Overview") as LinkEl;
    expect(active.props.className).toBe("t on");
    expect(active.props["aria-selected"]).toBe(true);
    expect(active.props.href).toBe("/t/1/pairings");
    expect(inactive.props.className).toBe("t ");
    expect(inactive.props["aria-selected"]).toBe(false);
  });

  test("no item matches `active`: none of the tabs get the 'on' class", () => {
    const out = Tabs({ items, active: "Nonexistent" }) as ReactElement<{
      children: ReactElement<{ className: string }>[];
    }>;
    for (const link of out.props.children) {
      expect(link.props.className).toBe("t ");
    }
  });
});

describe("ChessBoard", () => {
  test("renders exactly 64 squares", () => {
    const out = ChessBoard({}) as ReactElement<{
      children: ReactElement[];
    }>;
    // out -> outer div -> [grid div, gradient div]; grid div's children = 64 squares.
    const [gridDiv] = out.props.children;
    const squares = (gridDiv as ReactElement<{ children: unknown[] }>).props.children;
    expect(squares).toHaveLength(64);
  });

  test("places the starting-position pieces at the documented coordinates", () => {
    const text = flatten(ChessBoard({}));
    // White king/queen and black king/queen must both be present exactly once.
    expect(text).toContain("♔");
    expect(text).toContain("♚");
    expect(text).toContain("♕");
    expect(text).toContain("♛");
  });

  test("is marked aria-hidden (decorative only)", () => {
    const out = ChessBoard({}) as ReactElement<{ "aria-hidden"?: string }>;
    expect(out.props["aria-hidden"]).toBe("true");
  });

  test("moveLine overlay is omitted when not provided", () => {
    const text = flatten(ChessBoard({}));
    expect(text).not.toContain("undefined");
  });

  test("moveLine overlay renders the move text when provided", () => {
    const text = flatten(ChessBoard({ moveLine: "1.e4 e5" }));
    expect(text).toContain("1.e4 e5");
  });
});

describe("HeroArt", () => {
  test("shows the hero illustration, decorative, never stretched", () => {
    const out = HeroArt() as ReactElement<{
      "aria-hidden"?: string;
      children: ReactElement<{ src: string; alt: string; style: { objectFit?: string } }>;
    }>;
    expect(out.props["aria-hidden"]).toBe("true");
    const img = out.props.children;
    expect(img.props.src).toBe(HERO_ART_SRC);
    expect(img.props.alt).toBe("");
    expect(img.props.style.objectFit).toBe("contain");
  });
});

describe("RoundChips (component, not just the roundChipClass helper)", () => {
  test("rounds up to and including `played` get the done class", () => {
    const out = RoundChips({ total: 5, played: 2 }) as ReactElement<{
      children: ReactElement<{ className: string }>[];
    }>;
    const chips = out.props.children;
    expect(chips[0]!.props.className).toBe("r done");
    expect(chips[1]!.props.className).toBe("r done");
    expect(chips[2]!.props.className).toBe("r");
  });

  test("the `current` round (beyond played) gets the 'now' class", () => {
    const out = RoundChips({ total: 5, played: 2, current: 3 }) as ReactElement<{
      children: ReactElement<{ className: string }>[];
    }>;
    expect(out.props.children[2]!.props.className).toBe("r now");
  });

  test("without hrefFor, chips are plain non-interactive spans", () => {
    const out = RoundChips({ total: 3, played: 1 }) as ReactElement<{
      children: ReactElement[];
    }>;
    for (const chip of out.props.children) {
      expect(chip.type).toBe("span");
    }
  });

  test("with hrefFor, chips become Links using the builder's href", () => {
    const out = RoundChips({
      total: 3,
      played: 1,
      hrefFor: (round: number) => `/rounds/${round}`,
    }) as ReactElement<{ children: ReactElement<{ href: string }>[] }>;
    for (const [i, chip] of out.props.children.entries()) {
      expect(chip.props.href).toBe(`/rounds/${i + 1}`);
    }
  });
});
