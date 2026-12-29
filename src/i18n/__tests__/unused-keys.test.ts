import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import en from "../../../messages/en.json";

/**
 * F-C2 (altbach-day follow-up): a message nobody can show is dead weight in 31
 * bundles — and a translator's time. `apiError.standingsCrosstableNotForKnockout`
 * outlived its 400 (F-B6) and `common.selectAll` its only checkbox (F-C1).
 *
 * The check is deliberately coarse: a key of a guarded namespace must appear
 * as an identifier somewhere in the application source (tests and generated
 * code excluded). That is a necessary condition, not a proof of use, so it
 * never fails a key reached through a template string as long as its name is
 * spelled out somewhere; it catches the key whose last caller was removed.
 * Guarded: the flat namespaces whose keys are always spelled out at the call
 * site (`apiError` via `{ ns, key }` literals and ApiError keys, `common` via
 * `tc("…")`).
 */
const GUARDED = ["apiError", "common"] as const;

const SRC = join(__dirname, "../..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== "__tests__" && name !== "generated" && name !== "test") out.push(...sourceFiles(path));
    } else if (/\.(ts|tsx|mts|mjs)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(path);
    }
  }
  return out;
}

describe("F-C2: no unused message keys in the guarded namespaces", () => {
  const identifiers = new Set<string>();
  for (const file of sourceFiles(SRC)) {
    for (const m of readFileSync(file, "utf-8").matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) identifiers.add(m[0]);
  }

  it.each(GUARDED)("every %s key is named in the source", (ns) => {
    const bundle = (en as Record<string, Record<string, unknown>>)[ns];
    const unused = Object.entries(bundle)
      .filter(([key, value]) => typeof value === "string" && !identifiers.has(key))
      .map(([key]) => `${ns}.${key}`);
    expect(unused).toEqual([]);
  });

  it("the keys F-C2 removed stay removed", () => {
    expect(Object.keys(en.apiError)).not.toContain("standingsCrosstableNotForKnockout");
    expect(Object.keys(en.common)).not.toContain("selectAll");
  });
});
