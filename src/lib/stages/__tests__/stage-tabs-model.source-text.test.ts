import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The RSC boundary around the stage tab strip (the query-string contract of
 * its links is in stage-tabs-model.test.ts).
 *
 * **Why the boundary needs a test at all.** `buildStageTabs` used to be exported
 * from `src/components/tournament/stage-tabs.tsx`, which starts with
 * `"use client"`. Four Server Components CALL it during render. In the server
 * graph a client module's exports are replaced by client *references* — objects
 * React can serialize and hand to the browser, not functions — so invoking one
 * throws "Attempted to call buildStageTabs() from the server" and the page 500s.
 * Nothing in `tsc`, `eslint` or a component render test catches that: the types
 * are perfectly fine and the function is perfectly real when a *test* imports it.
 * Only a build or a request finds it. So the invariant is pinned as source facts:
 * the model module carries no directive, and every server caller imports from it.
 */

/*
 * Kept as a source-text test on purpose (docs/plans/entropy-refactoring-round-2.md,
 * Issue 1): a "use client" directive and the module a server page imports from
 * are not observable when vitest runs the code; only the Next build's server
 * graph replaces client exports with references. There is no behaviour to call.
 */

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const MODEL = "src/lib/stages/stage-tabs-model.ts";
const CLIENT = "src/components/tournament/stage-tabs.tsx";

/** The four Server Components that call `buildStageTabs()` as a function. */
const SERVER_CALLERS = [
  "src/app/public/tournaments/[slugOrId]/page.tsx",
  "src/app/public/tournaments/[slugOrId]/pairings/page.tsx",
  "src/app/public/tournaments/[slugOrId]/crosstable/page.tsx",
  "src/app/(dashboard)/tournaments/[id]/pairings/page.tsx",
];

describe("RSC boundary: the tab model is server-safe", () => {
  it("stage-tabs-model.ts carries NO 'use client' directive", () => {
    const source = read(MODEL);
    // Not a substring search: the words appear in this module's own prose. The
    // directive is only a directive on the first statement line.
    const firstCode = source
      .split("\n")
      .find((line) => line.trim().length > 0 && !line.trim().startsWith("/*") && !line.trim().startsWith("*") && !line.trim().startsWith("//"));
    expect(firstCode?.trim()).not.toMatch(/^["']use client["']/);
    expect(source).not.toMatch(/^\s*["']use client["'];?\s*$/m);
  });

  it("stage-tabs.tsx IS a client module — that is exactly why the split exists", () => {
    expect(read(CLIENT).split("\n")[0].trim()).toBe('"use client";');
  });

  it("the model imports nothing from a client module (it must stay callable on the server)", () => {
    const source = read(MODEL);
    expect(source).not.toContain("next-intl");
    expect(source).not.toContain("next/link");
    expect(source).not.toContain("react");
    expect(source).not.toContain("@/components/");
  });

  it.each(SERVER_CALLERS)("%s calls buildStageTabs but imports it from the model", (file) => {
    const source = read(file);
    // It really does invoke it — otherwise this test would pass vacuously if the
    // page stopped building tabs.
    expect(source).toContain("buildStageTabs({");
    expect(source).toMatch(
      /import \{[^}]*buildStageTabs[\s\S]*?\} from "@\/lib\/stages\/stage-tabs-model";/,
    );
    // …and never through the client component, which is the regression.
    const componentImport = source.match(
      /import \{([^}]*)\} from "@\/components\/tournament\/stage-tabs";/,
    );
    expect(componentImport, `${file} still imports the client module`).not.toBeNull();
    expect(componentImport![1]).not.toContain("buildStageTabs");
    expect(componentImport![1]).not.toContain("stageTabHref");
    expect(componentImport![1]).not.toContain("categoryChipHref");
  });

  it("the client module re-exports the model, so client importers keep one site", () => {
    const source = read(CLIENT);
    expect(source).toMatch(
      /export \{[\s\S]*?buildStageTabs[\s\S]*?\} from "@\/lib\/stages\/stage-tabs-model";/,
    );
    expect(source).not.toMatch(/^export function buildStageTabs/m);
  });
});
