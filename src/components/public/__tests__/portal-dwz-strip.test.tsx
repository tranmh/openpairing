import { describe, test, expect } from "vitest";
import type { ReactElement } from "react";

// PortalDwzStrip has zero test coverage. Its only hook is useTranslations
// (globally mocked), so it's callable directly as a plain function.

import { PortalDwzStrip } from "../portal-dwz-strip";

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

// Find the delta <span>'s inline color style — walk to the last span in the
// baseline row (the one holding sign+delta).
function findDeltaColor(node: unknown): string | undefined {
  if (node == null || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const n of node) {
      const found = findDeltaColor(n);
      if (found) return found;
    }
    return undefined;
  }
  const el = node as ReactElement<{ style?: { color?: string }; children?: unknown }>;
  if ("props" in el) {
    const style = el.props?.style;
    if (style && "color" in style && style.color !== "var(--bg-muted)") {
      return style.color;
    }
    return findDeltaColor(el.props?.children);
  }
  return undefined;
}

describe("PortalDwzStrip", () => {
  test("positive delta gets a '+' sign and the ok color", () => {
    const out = PortalDwzStrip({
      ratingOld: 1500,
      ratingNew: 1520,
      delta: 20,
      isProvisional: false,
      roundsRemaining: 0,
    });
    expect(flatten(out)).toContain("+20");
    expect(findDeltaColor(out)).toBe("var(--bg-ok)");
  });

  test("negative delta gets no extra sign (native minus) and the error color", () => {
    const out = PortalDwzStrip({
      ratingOld: 1500,
      ratingNew: 1480,
      delta: -20,
      isProvisional: false,
      roundsRemaining: 0,
    });
    const text = flatten(out);
    expect(text).toContain("-20");
    expect(text).not.toContain("+-20");
    expect(findDeltaColor(out)).toBe("var(--bg-err)");
  });

  test("zero delta gets no sign and the muted color", () => {
    const out = PortalDwzStrip({
      ratingOld: 1500,
      ratingNew: 1500,
      delta: 0,
      isProvisional: false,
      roundsRemaining: 0,
    });
    const text = flatten(out);
    expect(text).toContain("0");
    expect(findDeltaColor(out)).toBeUndefined(); // muted is filtered out above
  });

  test("shows the old -> new rating transition", () => {
    const out = PortalDwzStrip({
      ratingOld: 1500,
      ratingNew: 1520,
      delta: 20,
      isProvisional: false,
      roundsRemaining: 0,
    });
    expect(flatten(out)).toContain("1500");
    expect(flatten(out)).toContain("1520");
  });

  test("isProvisional=true shows the provisional hint", () => {
    const out = PortalDwzStrip({
      ratingOld: 1500,
      ratingNew: 1520,
      delta: 20,
      isProvisional: true,
      roundsRemaining: 3,
    });
    expect(flatten(out)).toContain("portal.dwz.provisional");
  });

  test("isProvisional=false hides the provisional hint", () => {
    const out = PortalDwzStrip({
      ratingOld: 1500,
      ratingNew: 1520,
      delta: 20,
      isProvisional: false,
      roundsRemaining: 0,
    });
    expect(flatten(out)).not.toContain("portal.dwz.provisional");
  });
});
