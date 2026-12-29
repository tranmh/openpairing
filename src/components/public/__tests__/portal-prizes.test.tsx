import { describe, test, expect } from "vitest";
import type { ReactElement } from "react";

// PortalPrizes has zero test coverage. Its only hook is useTranslations
// (globally mocked), so it's callable directly as a plain function.

import { PortalPrizes } from "../portal-prizes";

function flatten(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flatten).join("");
  const el = node as ReactElement;
  if (typeof el === "object" && "props" in el) {
    const props = (el as ReactElement<{ children?: unknown }>).props;
    return flatten(props?.children);
  }
  return "";
}

function collectStyles(node: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => collectStyles(n, out));
    return out;
  }
  const el = node as ReactElement<{ style?: Record<string, unknown>; children?: unknown }>;
  if ("props" in el) {
    if (el.props?.style) out.push(el.props.style);
    collectStyles(el.props?.children, out);
  }
  return out;
}

describe("PortalPrizes", () => {
  test("renders null (nothing) when there are no prizes", () => {
    const out = PortalPrizes({ prizes: [], currency: "EUR" });
    expect(out).toBeNull();
  });

  test("lists every prize with its amount and currency", () => {
    const out = PortalPrizes({
      prizes: [
        { place: 1, amount: 500 },
        { place: 2, amount: 250 },
      ],
      currency: "EUR",
    });
    const text = flatten(out);
    expect(text).toContain("500.00");
    expect(text).toContain("250.00");
    expect(text).toContain("EUR");
  });

  test("marks the player's own earned place with a star and highlight styling", () => {
    const out = PortalPrizes({
      prizes: [
        { place: 1, amount: 500 },
        { place: 2, amount: 250 },
      ],
      currency: "EUR",
      earnedPlace: 2,
    });
    const text = flatten(out);
    expect(text).toContain("★");
    expect(text).toContain("portal.prizes.yours");

    const styles = collectStyles(out);
    const highlighted = styles.filter((s) => s.color === "var(--bg-accent)");
    expect(highlighted.length).toBe(1);
  });

  test("no earnedPlace (undefined/null) highlights nothing", () => {
    const out = PortalPrizes({
      prizes: [{ place: 1, amount: 500 }],
      currency: "EUR",
    });
    expect(flatten(out)).not.toContain("★");

    const outNull = PortalPrizes({
      prizes: [{ place: 1, amount: 500 }],
      currency: "EUR",
      earnedPlace: null,
    });
    expect(flatten(outNull)).not.toContain("★");
  });

  test("earnedPlace that doesn't match any listed prize highlights nothing (no false star)", () => {
    const out = PortalPrizes({
      prizes: [{ place: 1, amount: 500 }],
      currency: "EUR",
      earnedPlace: 5,
    });
    expect(flatten(out)).not.toContain("★");
  });

  test("the last prize row has no bottom border, earlier rows do", () => {
    const out = PortalPrizes({
      prizes: [
        { place: 1, amount: 500 },
        { place: 2, amount: 250 },
        { place: 3, amount: 100 },
      ],
      currency: "EUR",
    });
    const styles = collectStyles(out).filter((s) => "borderBottom" in s);
    expect(styles.length).toBe(3);
    expect(styles[0].borderBottom).not.toBe("none");
    expect(styles[1].borderBottom).not.toBe("none");
    expect(styles[2].borderBottom).toBe("none");
  });
});
