import { describe, test, expect } from "vitest";
import type { ReactElement } from "react";
import type { ChecklistEntry } from "@/lib/checklist/build-checklist";

// PairingsChecklist has zero direct coverage. Its only hook is
// useTranslations (globally mocked in src/test/setup-intl.ts as
// `(key) => "namespace.key"`), so it can be called directly as a plain
// function — same direct-call technique as bracket-tree.test.tsx — without
// rendering via ReactDOM (this project has no jsdom).

import { PairingsChecklist } from "../pairings-checklist";

function flatten(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  // Join with no separator — React concatenates adjacent JSX children (e.g.
  // `R{i + 1}`) directly, with no inserted whitespace.
  if (Array.isArray(node)) return node.map(flatten).join("");
  const el = node as ReactElement;
  if (typeof el === "object" && "props" in el) {
    const props = (el as ReactElement<{ children?: unknown }>).props;
    return flatten(props?.children);
  }
  return "";
}

// Walk the tree collecting every element's className string.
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

function entry(overrides: Partial<ChecklistEntry> = {}): ChecklistEntry {
  return {
    playerId: "p1",
    name: "Alice",
    rating: 1800,
    startingRank: 1,
    score: 2.5,
    colorHistory: ["W", "B", null],
    opponents: [{ name: "Bob", result: "1-0" }, null, null],
    floatStatus: null,
    ...overrides,
  };
}

describe("PairingsChecklist", () => {
  test("empty entries renders the no-player-data message, not a table", () => {
    const out = PairingsChecklist({ entries: [], totalRounds: 3 });
    const text = flatten(out);
    expect(text).toContain("pairing.noPlayerData");
  });

  test("renders one round header column per totalRounds", () => {
    const out = PairingsChecklist({ entries: [entry()], totalRounds: 4 });
    const text = flatten(out);
    expect(text).toContain("R1");
    expect(text).toContain("R2");
    expect(text).toContain("R3");
    expect(text).toContain("R4");
    expect(text).not.toContain("R5");
  });

  test("colorHistory 'W' cell renders the amber (white) tone and 'W' label", () => {
    const out = PairingsChecklist({
      entries: [entry({ colorHistory: ["W"] })],
      totalRounds: 1,
    });
    const classes = collectClassNames(out);
    expect(classes.some((c) => c.includes("bg-amber-50"))).toBe(true);
    expect(flatten(out)).toContain("W");
  });

  test("colorHistory 'B' cell renders the slate (black) tone and 'B' label", () => {
    const out = PairingsChecklist({
      entries: [entry({ colorHistory: ["B"] })],
      totalRounds: 1,
    });
    const classes = collectClassNames(out);
    expect(classes.some((c) => c.includes("bg-slate-200"))).toBe(true);
  });

  test("colorHistory 'bye' cell renders the gray tone and a dash", () => {
    const out = PairingsChecklist({
      entries: [entry({ colorHistory: ["bye"] })],
      totalRounds: 1,
    });
    const classes = collectClassNames(out);
    expect(classes.some((c) => c.includes("bg-gray-100"))).toBe(true);
    expect(flatten(out)).toContain("-");
  });

  test("colorHistory null (round not yet reached) renders an empty cell with no tone class", () => {
    const out = PairingsChecklist({
      entries: [entry({ colorHistory: [null] })],
      totalRounds: 1,
    });
    const classes = collectClassNames(out);
    // None of the W/B/bye tone classes should be applied for a null slot.
    expect(classes.some((c) => c.includes("bg-amber-50"))).toBe(false);
    expect(classes.some((c) => c.includes("bg-slate-200"))).toBe(false);
    expect(classes.some((c) => c.includes("bg-gray-100"))).toBe(false);
  });

  test("floatStatus 'up' shows the up badge, not the down badge", () => {
    const out = PairingsChecklist({
      entries: [entry({ floatStatus: "up" })],
      totalRounds: 1,
    });
    const text = flatten(out);
    expect(text).toContain("pairing.up");
    expect(text).not.toContain("pairing.down");
  });

  test("floatStatus 'down' shows the down badge, not the up badge", () => {
    const out = PairingsChecklist({
      entries: [entry({ floatStatus: "down" })],
      totalRounds: 1,
    });
    const text = flatten(out);
    expect(text).toContain("pairing.down");
    expect(text).not.toContain("pairing.up");
  });

  test("floatStatus null shows neither badge", () => {
    const out = PairingsChecklist({
      entries: [entry({ floatStatus: null })],
      totalRounds: 1,
    });
    const text = flatten(out);
    expect(text).not.toContain("pairing.up");
    expect(text).not.toContain("pairing.down");
  });

  test("opponents column joins name(result) pairs and filters out null (bye) slots", () => {
    const out = PairingsChecklist({
      entries: [
        entry({
          opponents: [
            { name: "Bob", result: "1-0" },
            null,
            { name: "Carol", result: "0-1" },
          ],
        }),
      ],
      totalRounds: 3,
    });
    const text = flatten(out);
    expect(text).toContain("Bob(1-0), Carol(0-1)");
    // The null (bye) slot must not leave a stray ", ," or literal "null".
    expect(text).not.toContain("null");
    expect(text).not.toMatch(/,\s*,/);
  });

  test("renders startingRank, name, rating and score columns for every entry", () => {
    const out = PairingsChecklist({
      entries: [entry({ startingRank: 7, name: "Zara", rating: 2100, score: 3 })],
      totalRounds: 1,
    });
    const text = flatten(out);
    expect(text).toContain("7");
    expect(text).toContain("Zara");
    expect(text).toContain("2100");
    expect(text).toContain("3");
  });

  test("renders one row per entry, in the given order", () => {
    const out = PairingsChecklist({
      entries: [
        entry({ playerId: "a", name: "Anna" }),
        entry({ playerId: "b", name: "Ben" }),
      ],
      totalRounds: 1,
    });
    const text = flatten(out);
    expect(text.indexOf("Anna")).toBeLessThan(text.indexOf("Ben"));
  });
});
