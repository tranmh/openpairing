import { describe, test, expect } from "vitest";
import type { ReactElement } from "react";

// PortalFeeStatus has zero test coverage. Its only hook is useTranslations
// (globally mocked in src/test/setup-intl.ts), so it's callable directly as
// a plain function — same direct-call technique as bracket-tree.test.tsx.

import { PortalFeeStatus } from "../portal-fee-status";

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

describe("PortalFeeStatus", () => {
  test("PAID status uses the ok tag class and shows no pay-at-desk hint", () => {
    const out = PortalFeeStatus({ status: "PAID" });
    const classes = collectClassNames(out);
    expect(classes).toContain("bg-tag ok");
    expect(flatten(out)).not.toContain("portal.feeStatus.payAtDesk");
  });

  test("UNPAID status uses the warn tag class and shows the pay-at-desk hint", () => {
    const out = PortalFeeStatus({ status: "UNPAID" });
    const classes = collectClassNames(out);
    expect(classes).toContain("bg-tag warn");
    expect(flatten(out)).toContain("portal.feeStatus.payAtDesk");
  });

  test("WAIVED status uses the muted tag class and shows no pay-at-desk hint", () => {
    const out = PortalFeeStatus({ status: "WAIVED" });
    const classes = collectClassNames(out);
    expect(classes).toContain("bg-tag muted");
    expect(flatten(out)).not.toContain("portal.feeStatus.payAtDesk");
  });

  test("amount is formatted to 2 decimals with the given currency", () => {
    const out = PortalFeeStatus({ status: "UNPAID", amount: 42.5, currency: "USD" });
    expect(flatten(out)).toContain("42.50");
    expect(flatten(out)).toContain("USD");
  });

  test("currency defaults to EUR when not given", () => {
    const out = PortalFeeStatus({ status: "UNPAID", amount: 10 });
    expect(flatten(out)).toContain("EUR");
  });

  test("amount omitted or null renders no amount line at all", () => {
    const outUndefined = PortalFeeStatus({ status: "PAID" });
    expect(flatten(outUndefined)).not.toMatch(/\d+\.\d{2}/);

    const outNull = PortalFeeStatus({ status: "PAID", amount: null });
    expect(flatten(outNull)).not.toMatch(/\d+\.\d{2}/);
  });

  test("amount of exactly 0 still renders (falsy but not null/undefined)", () => {
    const out = PortalFeeStatus({ status: "WAIVED", amount: 0 });
    expect(flatten(out)).toContain("0.00");
  });
});
