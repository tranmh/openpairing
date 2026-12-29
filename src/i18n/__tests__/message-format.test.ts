import { describe, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  parse,
  TYPE,
  type MessageFormatElement,
} from "@formatjs/icu-messageformat-parser";
import { locales } from "../config";

/**
 * Every message in every locale must compile with the exact parser next-intl
 * uses at runtime (tags enabled). A mangled rich-text tag — e.g.
 * `<club>…</i>` (UNMATCHED_CLOSING_TAG) or a literal unescaped `<` such as
 * `<https://…` (INVALID_TAG) — otherwise crashes the page for that locale
 * only at render time.
 */

const MESSAGES_DIR = join(__dirname, "..", "..", "..", "messages");

function loadBundle(locale: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(join(MESSAGES_DIR, `${locale}.json`), "utf-8")
  );
}

function collectEntries(
  obj: Record<string, unknown>,
  prefix = ""
): { key: string; value: string }[] {
  const entries: { key: string; value: string }[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      entries.push(...collectEntries(value as Record<string, unknown>, path));
    } else if (typeof value === "string") {
      entries.push({ key: path, value });
    }
  }
  return entries;
}

/** Tag names used in a message, e.g. ["a", "club"], sorted with duplicates. */
function collectTags(elements: MessageFormatElement[]): string[] {
  const tags: string[] = [];
  for (const el of elements) {
    if (el.type === TYPE.tag) {
      tags.push(el.value);
      tags.push(...collectTags(el.children));
    } else if (el.type === TYPE.plural || el.type === TYPE.select) {
      for (const option of Object.values(el.options)) {
        tags.push(...collectTags(option.value));
      }
    }
  }
  return tags.sort();
}

function tryParse(message: string): {
  ast: MessageFormatElement[] | null;
  error: string | null;
} {
  try {
    return { ast: parse(message, { ignoreTag: false }), error: null };
  } catch (e) {
    return { ast: null, error: e instanceof Error ? e.message : String(e) };
  }
}

const enEntries = collectEntries(loadBundle("en"));
const enTags = new Map(
  enEntries.map((e) => {
    const { ast } = tryParse(e.value);
    return [e.key, ast ? collectTags(ast) : null] as const;
  })
);

describe("ICU message format validity (all locales)", () => {
  for (const locale of locales) {
    const entries = collectEntries(loadBundle(locale));

    describe(`${locale}.json`, () => {
      it("every message parses with next-intl's ICU parser (tags enabled)", () => {
        const failures: string[] = [];
        for (const { key, value } of entries) {
          const { error } = tryParse(value);
          if (error) failures.push(`${key}: ${error}\n    "${value}"`);
        }
        if (failures.length > 0) {
          throw new Error(
            `${failures.length} unparseable message(s) in ${locale}.json:\n  ${failures.join("\n  ")}`
          );
        }
      });

      it("rich-text tags match en.json exactly", () => {
        const mismatches: string[] = [];
        for (const { key, value } of entries) {
          const expected = enTags.get(key);
          if (expected === undefined || expected === null) continue;
          const { ast } = tryParse(value);
          if (!ast) continue; // reported by the parse test above
          const actual = collectTags(ast);
          if (JSON.stringify(actual) !== JSON.stringify(expected)) {
            mismatches.push(
              `${key}: en has <${expected.join(">, <") || "none"}>, ${locale} has <${actual.join(">, <") || "none"}>`
            );
          }
        }
        if (mismatches.length > 0) {
          throw new Error(
            `${mismatches.length} tag mismatch(es) in ${locale}.json vs en.json:\n  ${mismatches.join("\n  ")}`
          );
        }
      });
    });
  }
});
