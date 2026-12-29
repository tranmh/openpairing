import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import en from "../../../../messages/en.json";
// Component entries expand to their extracted siblings (src/test/read-component-sources.ts).
import { REPO_ROOT, componentSourceFiles } from "@/test/read-component-sources";

/**
 * Translation keys of PlayerTable and its siblings resolve in en.json.
 *
 * src/i18n/__tests__/namespaced-key-existence.test.ts only checks calls of a
 * translator bound by `useTranslations(...)` in the SAME file. The column
 * factory (player-table-column-defs.tsx / -detail-columns.tsx) is not a
 * component and receives `t`, `tc` and `th` through its context object, so
 * that scan cannot see its keys. This test closes the gap: every translator
 * name is bound to one namespace across all player-table files, and every
 * literal key of every file resolves in that namespace.
 */

const NAMESPACE: Record<string, string> = {
  t: "player",
  tc: "common",
  th: "arbiterHelp",
  tSort: "sortingDisplay",
  tFide: "fideMode",
  tApi: "tournamentApi",
};

function hasKey(ns: string, key: string): boolean {
  let node: unknown = en;
  for (const part of `${ns}.${key}`.split(".")) {
    if (node && typeof node === "object" && part in (node as Record<string, unknown>)) {
      node = (node as Record<string, unknown>)[part];
    } else {
      return false;
    }
  }
  return true;
}

const files = componentSourceFiles("src/components/tournament/player-table.tsx").map((file) => ({
  file,
  source: readFileSync(resolve(REPO_ROOT, file), "utf-8"),
}));

describe("player-table translation keys", () => {
  it("binds each translator name to the same namespace in every file", () => {
    const bindings: string[] = [];
    for (const { file, source } of files) {
      for (const m of source.matchAll(/const\s+(\w+)\s*=\s*useTranslations\(\s*["']([\w.]+)["']\s*\)/g)) {
        if (NAMESPACE[m[1]!] !== m[2]) bindings.push(`${file}: ${m[1]} = useTranslations("${m[2]}")`);
      }
    }
    expect(bindings).toEqual([]);
  });

  it("every literal key resolves in its translator's namespace", () => {
    const missing: string[] = [];
    let checked = 0;
    for (const { file, source } of files) {
      for (const [name, ns] of Object.entries(NAMESPACE)) {
        const call = new RegExp(`(?<![\\w.])${name}(?:\\.(?:rich|markup|raw))?\\(\\s*["']([\\w.-]+)["']\\s*[,)]`, "g");
        for (const m of source.matchAll(call)) {
          checked++;
          if (!hasKey(ns, m[1]!)) missing.push(`${file}: ${name}("${m[1]}") → ${ns}.${m[1]}`);
        }
      }
    }
    expect(missing).toEqual([]);
    // Sanity: the scan saw the column factory's keys, not just the components'.
    expect(checked).toBeGreaterThan(100);
  });

  it("sees the keys of the column factory", () => {
    const factory = files.find((f) => f.file.endsWith("player-table-column-defs.tsx"))!.source;
    expect(factory).toMatch(/t\("sno"\)/);
    const detail = files.find((f) => f.file.endsWith("player-table-detail-columns.tsx"))!.source;
    expect(detail).toMatch(/th\("players\.subgroup"\)/);
  });
});
