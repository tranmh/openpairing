import { describe, test, expect } from "vitest";
import type { ReactElement } from "react";

// PortalSchedule has zero test coverage. Its only hook is useTranslations
// (globally mocked), so it's callable directly as a plain function.

import { PortalSchedule } from "../portal-schedule";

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

describe("PortalSchedule", () => {
  test("renders null when the schedule is empty", () => {
    const out = PortalSchedule({ schedule: [], locale: "en" });
    expect(out).toBeNull();
  });

  test("lists every round number", () => {
    const out = PortalSchedule({
      schedule: [
        { roundNumber: 1, dateTime: "2026-05-01T18:00:00Z" },
        { roundNumber: 2, dateTime: "2026-05-02T18:00:00Z" },
      ],
      locale: "en",
    });
    const text = flatten(out);
    expect(text).toContain("1");
    expect(text).toContain("2");
  });

  test("formats each dateTime using the given locale (not a fixed one)", () => {
    const enOut = flatten(
      PortalSchedule({
        schedule: [{ roundNumber: 1, dateTime: "2026-05-01T18:00:00Z" }],
        locale: "en-US",
      }),
    );
    const deOut = flatten(
      PortalSchedule({
        schedule: [{ roundNumber: 1, dateTime: "2026-05-01T18:00:00Z" }],
        locale: "de-DE",
      }),
    );
    // en-US and de-DE format dates differently (slash vs dot separators) —
    // a hardcoded/ignored locale would make these identical.
    expect(enOut).not.toBe(deOut);
  });

  test("the last schedule row has no bottom border, earlier rows do", () => {
    const out = PortalSchedule({
      schedule: [
        { roundNumber: 1, dateTime: "2026-05-01T18:00:00Z" },
        { roundNumber: 2, dateTime: "2026-05-02T18:00:00Z" },
      ],
      locale: "en",
    });
    const styles = collectStyles(out).filter((s) => "borderBottom" in s);
    expect(styles.length).toBe(2);
    expect(styles[0].borderBottom).not.toBe("none");
    expect(styles[1].borderBottom).toBe("none");
  });
});
