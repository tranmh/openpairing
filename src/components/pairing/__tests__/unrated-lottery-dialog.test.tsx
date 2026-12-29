import { describe, test, expect, vi } from "vitest";
import type { ReactElement } from "react";

// Pins the dialog's prop -> content mapping. Same direct-call + flatten
// technique as sort-warning-dialog.test.tsx (no jsdom in this project); the
// local next-intl mock appends interpolation params so the plural `count`
// is observable.
vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string, params?: Record<string, unknown>) =>
    `${namespace}.${key}${params ? ` ${JSON.stringify(params)}` : ""}`,
}));

import { UnratedLotteryDialog } from "../unrated-lottery-dialog";

function flatten(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flatten).join(" ");
  const el = node as ReactElement;
  if (typeof el === "object" && "props" in el) {
    const props = (el as ReactElement<{ children?: unknown }>).props;
    return flatten(props?.children);
  }
  return "";
}

const noop = () => {};

const base = {
  open: true,
  onOpenChange: noop,
  onConfirm: noop,
  working: false,
} as const;

describe("UnratedLotteryDialog", () => {
  test("renders nothing when warning is null", () => {
    const out = UnratedLotteryDialog({ ...base, warning: null, kind: "players" });
    expect(out).toBeNull();
  });

  test("players variant: title, plural count line, all four consequences, confirm label", () => {
    const out = UnratedLotteryDialog({
      ...base,
      warning: { count: 3, affectedNames: ["A", "B", "C"] },
      kind: "players",
    });
    const text = flatten(out);
    expect(text).toContain("pairing.unratedLotteryTitle");
    expect(text).toContain('pairing.unratedLotteryCountPlayers {"count":3}');
    expect(text).not.toContain("unratedLotteryCountTeams");
    expect(text).toContain("pairing.unratedLotteryConsequenceShuffle");
    expect(text).toContain("pairing.unratedLotteryConsequencePolicy");
    expect(text).toContain("pairing.unratedLotteryConsequenceNotConform");
    expect(text).toContain("pairing.unratedLotteryConsequenceIrreversible");
    expect(text).toContain("pairing.unratedLotteryConfirm");
    expect(text).toContain("common.cancel");
  });

  test("teams variant uses the teams plural key", () => {
    const out = UnratedLotteryDialog({
      ...base,
      warning: { count: 1, affectedNames: ["Team A"] },
      kind: "teams",
    });
    const text = flatten(out);
    expect(text).toContain('pairing.unratedLotteryCountTeams {"count":1}');
    expect(text).not.toContain("unratedLotteryCountPlayers");
  });

  test("server-localized details lines are shown verbatim", () => {
    const out = UnratedLotteryDialog({
      ...base,
      warning: {
        count: 2,
        affectedNames: ["Alice", "Bob"],
        details: ["Betroffene Spieler: Alice, Bob"],
      },
      kind: "players",
    });
    expect(flatten(out)).toContain("Betroffene Spieler: Alice, Bob");
  });

  test("working state swaps the confirm label for the generating indicator", () => {
    const out = UnratedLotteryDialog({
      ...base,
      working: true,
      warning: { count: 2, affectedNames: [] },
      kind: "players",
    });
    const text = flatten(out);
    expect(text).toContain("common.generating");
    expect(text).not.toContain("pairing.unratedLotteryConfirm");
  });
});
