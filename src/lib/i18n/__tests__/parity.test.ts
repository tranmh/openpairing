import { describe, it, expect } from "vitest";
import en from "../../../../messages/en.json";
import de from "../../../../messages/de.json";

type JsonValue = string | number | boolean | null | JsonObject | JsonValue[];
interface JsonObject {
  [key: string]: JsonValue;
}

function flatten(obj: JsonValue, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return [prefix];
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...flatten(v as JsonValue, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

/**
 * Extract top-level ICU placeholder names from a translation string.
 *
 * ICU plurals look like `{count, plural, one {round} other {rounds}}`. We only
 * want the outer placeholder name (`count`); the words inside `{round}` and
 * `{rounds}` are message text, not variables. A naive regex picks both up,
 * which then produces false positives when the inner words differ between
 * locales (DE: `Runde/Runden`, EN: `round/rounds`). So we scan brace-by-brace
 * and only record names at depth 1.
 */
function extractVars(s: string): string[] {
  const names: string[] = [];
  let depth = 0;
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === "{") {
      depth++;
      if (depth === 1) {
        // Read identifier characters that follow.
        let j = i + 1;
        while (j < s.length && /\w/.test(s[j]!)) j++;
        const name = s.slice(i + 1, j);
        if (name) names.push(name);
        i = j;
        continue;
      }
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
    }
    i++;
  }
  return [...new Set(names)].sort();
}

function getString(obj: JsonValue, dottedPath: string): string | null {
  const parts = dottedPath.split(".");
  let cur: JsonValue = obj;
  for (const p of parts) {
    if (cur === null || typeof cur !== "object" || Array.isArray(cur)) return null;
    cur = (cur as JsonObject)[p] ?? null;
  }
  return typeof cur === "string" ? cur : null;
}

describe("i18n parity (DE ↔ EN)", () => {
  const enKeys = flatten(en as JsonValue);
  const deKeys = flatten(de as JsonValue);

  it("has identical key sets", () => {
    const inEnNotDe = enKeys.filter((k) => !deKeys.includes(k));
    const inDeNotEn = deKeys.filter((k) => !enKeys.includes(k));
    expect(inEnNotDe, `Keys present in EN but missing in DE`).toEqual([]);
    expect(inDeNotEn, `Keys present in DE but missing in EN`).toEqual([]);
  });

  it("has matching ICU placeholders for every shared key", () => {
    const mismatches: { key: string; en: string[]; de: string[] }[] = [];
    for (const key of enKeys) {
      if (!deKeys.includes(key)) continue;
      const enStr = getString(en as JsonValue, key);
      const deStr = getString(de as JsonValue, key);
      if (enStr == null || deStr == null) continue;
      const enVars = extractVars(enStr);
      const deVars = extractVars(deStr);
      if (JSON.stringify(enVars) !== JSON.stringify(deVars)) {
        mismatches.push({ key, en: enVars, de: deVars });
      }
    }
    expect(mismatches, `Placeholder variable mismatches`).toEqual([]);
  });
});
