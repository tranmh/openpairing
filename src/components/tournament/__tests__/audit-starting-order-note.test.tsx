import { describe, test, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactElement } from "react";

// Same direct-call technique as sort-warning-dialog.test.tsx (no jsdom):
// the translator mock appends interpolation params so they are observable.
vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => (key: string, params?: Record<string, unknown>) =>
    `${namespace}.${key}${params ? ` ${JSON.stringify(params)}` : ""}`,
}));

import { AuditStartingOrderNote } from "../audit-starting-order-note";

/**
 * R4(c): the arbiter's Activity tab renders the round-1 starting-order
 * override in plain words, not only as raw meta JSON.
 */
function text(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join(" ");
  const el = node as ReactElement<{ children?: unknown }>;
  return typeof el === "object" && "props" in el ? text(el.props?.children) : "";
}

describe("AuditStartingOrderNote", () => {
  test("Swiss: 'did not follow <criterion> — not FIDE-conform'", () => {
    const out = AuditStartingOrderNote({
      meta: {
        roundNumber: 1,
        startingOrderOverride: {
          criterion: "RATING_MAX",
          fideRatingType: "FIDE_BLITZ",
          fideRelevant: true,
          violations: { players: true },
        },
      },
    });
    const s = text(out);
    expect(s).toContain("audit.startingOrderOverrideFide");
    expect(s).toContain("sortingDisplay.RATING_MAX");
    expect(s).toContain("FIDE_BLITZ");
  });

  test("non-FIDE type: plain 'did not follow <criterion>'", () => {
    const s = text(
      AuditStartingOrderNote({
        meta: {
          startingOrderOverride: {
            criterion: "NATIONAL_RATING",
            fideRelevant: false,
            violations: { teamOrder: true },
          },
        },
      }),
    );
    expect(s).toContain("audit.startingOrderOverride ");
    expect(s).not.toContain("startingOrderOverrideFide");
  });

  test("board-order-only override names the teams instead", () => {
    const s = text(
      AuditStartingOrderNote({
        meta: {
          startingOrderOverride: {
            criterion: "NATIONAL_RATING",
            fideRelevant: true,
            violations: { boardOrder: [{ teamId: "a", teamName: "Alpha" }, { teamId: "b", teamName: "Beta" }] },
          },
        },
      }),
    );
    expect(s).toContain("audit.startingOrderOverrideBoards");
    expect(s).toContain("Alpha, Beta");
    expect(s).not.toContain("startingOrderOverrideFide");
  });

  test("renders nothing for entries without the override", () => {
    expect(AuditStartingOrderNote({ meta: { roundNumber: 2 } })).toBeNull();
    expect(AuditStartingOrderNote({ meta: undefined })).toBeNull();
  });
});

test("the Activity tab row renders the note", () => {
  const src = readFileSync(resolve(process.cwd(), "src/components/tournament/audit-table.tsx"), "utf8");
  expect(src).toContain("<AuditStartingOrderNote");
});
