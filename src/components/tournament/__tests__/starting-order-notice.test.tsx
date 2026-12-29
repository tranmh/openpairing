import { describe, test, expect } from "vitest";
// Component entries expand to their extracted siblings (src/test/read-component-sources.ts).
import { readScanSource } from "@/test/read-component-sources";
import type { ReactElement } from "react";
import {
  StartingOrderNotice,
  shouldShowStartingOrderNotice,
} from "../starting-order-notice";

/**
 * R6: while the field is still being entered (pre-R1), an unsorted starting
 * order is normal — the players / teams pages show a neutral, informational
 * notice ("does not yet follow <criterion> — re-sort before round 1") with an
 * inline re-sort action for users who may resort, and nothing for read-only
 * viewers. The hard "not FIDE-conform" wording belongs to the dialog's
 * "Continue anyway" and to the audit record.
 */

function allProps(node: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => allProps(n, out));
    return out;
  }
  const el = node as ReactElement<Record<string, unknown>>;
  if ("props" in el && el.props) {
    out.push(el.props);
    allProps(el.props.children, out);
  }
  return out;
}

function text(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join(" ");
  const el = node as ReactElement<{ children?: unknown }>;
  return typeof el === "object" && "props" in el ? text(el.props?.children) : "";
}

describe("shouldShowStartingOrderNotice", () => {
  const base = { readOnly: false, hasRounds: false, checksOrder: true, sorted: false };
  test("shown pre-R1 when the order is checked and unsorted", () => {
    expect(shouldShowStartingOrderNotice(base)).toBe(true);
  });
  test("hidden for read-only viewers", () => {
    expect(shouldShowStartingOrderNotice({ ...base, readOnly: true })).toBe(false);
  });
  test("hidden once rounds exist, when sorted, or when the type does not check the order", () => {
    expect(shouldShowStartingOrderNotice({ ...base, hasRounds: true })).toBe(false);
    expect(shouldShowStartingOrderNotice({ ...base, sorted: true })).toBe(false);
    expect(shouldShowStartingOrderNotice({ ...base, checksOrder: false })).toBe(false);
  });
});

describe("StartingOrderNotice", () => {
  test("neutral informational styling, message and inline action", () => {
    let clicked = false;
    const out = StartingOrderNotice({
      message: "does not yet follow X",
      actionLabel: "Re-sort",
      onAction: () => {
        clicked = true;
      },
      testId: "starting-order-not-sorted",
    });
    const root = allProps(out)[0];
    expect(root.role).toBe("status");
    expect(root["data-testid"]).toBe("starting-order-not-sorted");
    const styling = JSON.stringify(root.style ?? "") + String(root.className ?? "");
    expect(styling).not.toMatch(/err|destructive|warn|red|amber/);
    expect(text(out)).toContain("does not yet follow X");
    const button = allProps(out).find((p) => typeof p.onClick === "function");
    expect(button).toBeDefined();
    expect(text(button?.children)).toBe("Re-sort");
    (button!.onClick as () => void)();
    expect(clicked).toBe(true);
  });

  test("no action without onAction", () => {
    const out = StartingOrderNotice({ message: "m", testId: "x" });
    expect(allProps(out).find((p) => typeof p.onClick === "function")).toBeUndefined();
  });
});

describe("players / teams pages use the neutral notice", () => {
  for (const rel of [
    "src/components/tournament/player-table.tsx",
    "src/components/tournament/team-table.tsx",
  ]) {
    test(rel, () => {
      const src = readScanSource(rel);
      expect(src).toContain("<StartingOrderNotice");
      expect(src).toContain("shouldShowStartingOrderNotice(");
      expect(src).not.toMatch(/NotSorted(Notice)?Fide/);
    });
  }
});
