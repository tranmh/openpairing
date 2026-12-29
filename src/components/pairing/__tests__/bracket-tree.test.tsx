import { describe, test, expect, vi } from "vitest";
import type { ReactElement } from "react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => `t:${key}`,
}));

import { BracketTree } from "../bracket-tree";

interface BracketMatch {
  slotNumber: number;
  player1: { id: string; name: string; seed: number } | null;
  player2: { id: string; name: string; seed: number } | null;
  score1: number | null;
  score2: number | null;
  winnerId: string | null;
  status: "pending" | "in_progress" | "completed";
}

const mkMatch = (
  slotNumber: number,
  p1: string,
  p2: string,
): BracketMatch => ({
  slotNumber,
  player1: { id: p1, name: p1, seed: 1 },
  player2: { id: p2, name: p2, seed: 2 },
  score1: null,
  score2: null,
  winnerId: null,
  status: "pending",
});

function renderTextContent(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(renderTextContent).join(" ");
  const el = node as ReactElement;
  if (typeof el === "object" && "props" in el) {
    const props = (el as ReactElement<{ children?: unknown }>).props;
    return renderTextContent(props?.children);
  }
  return "";
}

describe("BracketTree", () => {
  test("emits the noBracketData translation when rounds list is empty", () => {
    const out = BracketTree({ rounds: [] });
    expect(renderTextContent(out)).toContain("t:noBracketData");
  });

  test("renders WINNER bracket without footer label", () => {
    const out = BracketTree({
      rounds: [{ label: "Round 1", matches: [mkMatch(1, "a", "b")] }],
      bracketType: "WINNER",
    });
    const text = renderTextContent(out);
    expect(text).not.toContain("t:bracketLabel.losers");
    expect(text).not.toContain("t:bracketLabel.grandFinal");
    expect(text).toContain("Round 1");
  });

  test("renders LOSER bracket footer label", () => {
    const out = BracketTree({
      rounds: [{ label: "L-R1", matches: [mkMatch(1, "a", "b")] }],
      bracketType: "LOSER",
    });
    expect(renderTextContent(out)).toContain("t:bracketLabel.losers");
  });

  test("renders GRAND_FINAL bracket footer label", () => {
    const out = BracketTree({
      rounds: [{ label: "GF", matches: [mkMatch(1, "a", "b")] }],
      bracketType: "GRAND_FINAL",
    });
    expect(renderTextContent(out)).toContain("t:bracketLabel.grandFinal");
  });
});
