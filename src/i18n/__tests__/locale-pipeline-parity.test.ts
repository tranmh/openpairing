import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { locales } from "../config";

/**
 * The MT pipeline lists its target locales in several places. If they drift,
 * a rerun either skips a supported locale or resurrects a dropped one (e.g.
 * `fo` was removed from src/i18n/config.ts and gen_all.py but lingered in
 * run_all.sh — a rerun would have produced an unloadable messages/fo.json and
 * burned Google quota on it). This test pins every list to the config.
 *
 * MT targets = all configured locales minus the hand-maintained ones:
 * de/en are the authored sources, fr/ro are hand-translated (SKIP_ALWAYS in
 * gen_all.py).
 */

const ROOT = join(__dirname, "..", "..", "..");
const HAND_MAINTAINED = new Set(["de", "en", "fr", "ro"]);
const expectedTargets = locales
  .filter((l) => !HAND_MAINTAINED.has(l))
  .sort();

function read(rel: string): string {
  return readFileSync(join(ROOT, rel), "utf-8");
}

/** Extract the body of a delimited list and return its bare locale codes. */
function codesIn(body: string): string[] {
  // Matches "ar", 'ar' (python/js) and bare ar (bash array words); strips
  // comments first so words inside them don't count.
  const noComments = body
    .split("\n")
    .map((line) => line.replace(/(^|\s)#.*$/, "").replace(/\/\/.*$/, ""))
    .join("\n");
  return [...noComments.matchAll(/["']?\b([a-z]{2,3})\b["']?/g)].map(
    (m) => m[1]
  );
}

function bashArray(source: string, name: string): string[] {
  const m = source.match(new RegExp(`^${name}=\\(([^)]*)\\)`, "m"));
  if (!m) throw new Error(`array ${name}=(…) not found`);
  return codesIn(m[1]);
}

function bracketList(source: string, anchor: RegExp): string[] {
  const m = source.match(anchor);
  if (!m) throw new Error(`list not found for ${anchor}`);
  return codesIn(m[1]);
}

describe("MT pipeline locale lists stay in sync with src/i18n/config.ts", () => {
  it("run_all.sh ARGOS ∪ GOOGLE equals the MT target set", () => {
    const sh = read("scripts/i18n/run_all.sh");
    const argos = bashArray(sh, "ARGOS");
    const google = bashArray(sh, "GOOGLE");

    // No locale should be driven by both backends.
    const overlap = argos.filter((l) => google.includes(l));
    expect(overlap).toEqual([]);

    expect([...argos, ...google].sort()).toEqual(expectedTargets);
  });

  it("gen_all.py TARGETS equals the MT target set", () => {
    const py = read("scripts/i18n/gen_all.py");
    const targets = bracketList(py, /TARGETS\s*=\s*\[([\s\S]*?)\]/);
    expect([...targets].sort()).toEqual(expectedTargets);
  });

  it("fix_empties.mjs LOCALES equals the MT target set", () => {
    const mjs = read("scripts/i18n/fix_empties.mjs");
    const list = bracketList(mjs, /const LOCALES\s*=\s*\[([\s\S]*?)\]/);
    expect([...list].sort()).toEqual(expectedTargets);
  });

  it("every configured locale has a messages bundle", () => {
    for (const locale of locales) {
      expect(
        () => read(join("messages", `${locale}.json`)),
        `messages/${locale}.json missing`
      ).not.toThrow();
    }
  });

  it("every messages/*.json file corresponds to a configured locale (no orphans)", () => {
    // Reverse of the check above: a leftover/renamed bundle (e.g. a stale
    // `fo.json` after Faroese was dropped, or a typo'd filename from a manual
    // MT run) would sit unused and never get key-parity-checked by
    // translations.test.ts, which only iterates `locales`.
    const files = readdirSync(join(ROOT, "messages"))
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.slice(0, -".json".length))
      .sort();
    expect(files).toEqual([...locales].sort());
  });
});
