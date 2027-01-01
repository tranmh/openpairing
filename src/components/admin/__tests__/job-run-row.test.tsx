import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import en from "../../../../messages/en.json";
import { bundleTranslator } from "@/test/bundle-translator";

/**
 * An expanded job run shows its output in a focusable, named scroll region
 * (axe scrollable-region-focusable). Several open runs of the same kind must
 * not produce identically named `region` landmarks (axe landmark-unique):
 * the region is named by the row's visible kind and start-time cells.
 */

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: (namespace?: string) => bundleTranslator(en as Record<string, unknown>, namespace),
}));

// No DOM in this suite: render the row as it looks once mounted and expanded.
// Both boolean states of JobRunRow start false (`open`, `mounted`), so every
// `useState(false)` starts true here; effects do not run in a static render.
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: <S,>(initial: S | (() => S)) => actual.useState(initial === false ? (true as S) : initial),
  };
});

import { JobRunRow } from "../job-run-row";

function run(id: string, startedAt: string) {
  return {
    id,
    kind: "DB_BACKUP",
    trigger: "MANUAL",
    status: "SUCCESS",
    startedAt,
    finishedAt: new Date(new Date(startedAt).getTime() + 5_000).toISOString(),
    error: null,
    metadata: null,
    triggeredBy: null,
  };
}

/** The accessible name of the row's region: aria-label, else its aria-labelledby texts. */
function regionName(html: string): string {
  const region = html.match(/<pre\b[^>]*\brole="region"[^>]*>/)?.[0];
  expect(region, "the expanded row renders its output region").toBeDefined();
  const label = region!.match(/\saria-label="([^"]*)"/)?.[1];
  if (label !== undefined) return label;
  const ids = region!.match(/\saria-labelledby="([^"]*)"/)?.[1];
  expect(ids, "the region is named").toBeDefined();
  return ids!
    .split(/\s+/)
    .map((id) => {
      const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const el = html.match(new RegExp(`<(\\w+)\\b[^>]*\\sid="${escaped}"[^>]*>([^<]*)</\\1>`));
      expect(el, `aria-labelledby target #${id} exists`).not.toBeNull();
      return el![2].trim();
    })
    .join(" ");
}

describe("JobRunRow — the output region's accessible name", () => {
  it("differs between two open runs of the same kind and names the kind", () => {
    const a = renderToStaticMarkup(
      <table><tbody><JobRunRow run={run("run-a", "2099-01-01T12:00:00Z")} /></tbody></table>,
    );
    const b = renderToStaticMarkup(
      <table><tbody><JobRunRow run={run("run-b", "2099-01-02T12:00:00Z")} /></tbody></table>,
    );
    const nameA = regionName(a);
    const nameB = regionName(b);
    expect(nameA).toContain("DB backup");
    expect(nameB).toContain("DB backup");
    expect(nameA).not.toBe(nameB);
  });
});
