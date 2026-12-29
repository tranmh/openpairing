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
 * The MT pipeline used to restore the protected ICU `#` token with
 * `re.sub(r"\s*QHASHQ\s*", "#", …)`, eating the whitespace around it, and
 * translators trim a literal's edge whitespace, gluing the text before/after
 * a plural/select argument to its braces. Shipped damage looked like
 * `one {Varování#}` (renders "Varování3") and `…}}word` / `word{…`.
 *
 * Rule (de is the source of truth): wherever the de message delimits `#`
 * with whitespace (or branch edges / punctuation), and wherever de separates
 * a plural/select argument from the surrounding literal with whitespace, the
 * translation must not glue a letter/digit directly against it.
 *
 * CJK nuance: zh/ja legitimately write without spaces ("#警告" is fine), so a
 * neighbor character from a space-less script (Han, Hiragana, Katakana,
 * Hangul) is exempt. Latin/Cyrillic/etc. glue still fails in every locale.
 */

const MESSAGES_DIR = join(__dirname, "..", "..", "..", "messages");

// Letter/digit that makes "glued against # or braces" a real rendering bug —
// characters from space-less scripts are exempt (see header comment).
const GLUEY =
  /^(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{N}]$/u;
const SPACE = /^\s$/;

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

function tryParse(message: string): MessageFormatElement[] | null {
  try {
    return parse(message, { ignoreTag: false });
  } catch {
    return null; // unparseable messages are message-format.test.ts's job
  }
}

/** The literal characters directly adjacent to each `#` inside plural branches. */
function poundNeighbors(
  ast: MessageFormatElement[]
): { left: string | null; right: string | null }[] {
  const out: { left: string | null; right: string | null }[] = [];
  const walk = (elements: MessageFormatElement[]) => {
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (el.type === TYPE.pound) {
        const prev = elements[i - 1];
        const next = elements[i + 1];
        out.push({
          left:
            prev && prev.type === TYPE.literal ? prev.value.slice(-1) : null,
          right: next && next.type === TYPE.literal ? next.value[0] : null,
        });
      } else if (el.type === TYPE.plural || el.type === TYPE.select) {
        for (const option of Object.values(el.options)) walk(option.value);
      } else if (el.type === TYPE.tag) {
        walk(el.children);
      }
    }
  };
  walk(ast);
  return out;
}

/**
 * For each plural/select argument: the literal character directly before its
 * `{` and directly after its `}}` (null when the neighbor is not a literal).
 */
function argEdgeNeighbors(
  ast: MessageFormatElement[]
): { before: string | null; after: string | null }[] {
  const out: { before: string | null; after: string | null }[] = [];
  const walk = (elements: MessageFormatElement[]) => {
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (el.type === TYPE.plural || el.type === TYPE.select) {
        const prev = elements[i - 1];
        const next = elements[i + 1];
        out.push({
          before:
            prev && prev.type === TYPE.literal ? prev.value.slice(-1) : null,
          after: next && next.type === TYPE.literal ? next.value[0] : null,
        });
        for (const option of Object.values(el.options)) walk(option.value);
      } else if (el.type === TYPE.tag) {
        walk(el.children);
      }
    }
  };
  walk(ast);
  return out;
}

// ── de baseline: which keys demand which spacing ────────────────────────────
const deEntries = collectEntries(loadBundle("de"));

// Keys where every `#` in de is whitespace-delimited (branch edges count as
// delimited; trailing punctuation like "#." does not demand a space).
const deHashSpacedKeys = new Set<string>();
// Keys where de separates the literal from the plural/select argument with
// whitespace on the given side (and never glues a letter/digit there).
const deSpaceBeforeArg = new Set<string>();
const deSpaceAfterArg = new Set<string>();

for (const { key, value } of deEntries) {
  const ast = tryParse(value);
  if (!ast) continue;

  const pounds = poundNeighbors(ast);
  if (
    pounds.length > 0 &&
    pounds.every(
      (p) =>
        (p.left === null || SPACE.test(p.left)) &&
        (p.right === null || !GLUEY.test(p.right))
    )
  ) {
    deHashSpacedKeys.add(key);
  }

  const edges = argEdgeNeighbors(ast);
  const befores = edges.map((e) => e.before).filter((c) => c !== null);
  const afters = edges.map((e) => e.after).filter((c) => c !== null);
  if (befores.some((c) => SPACE.test(c)) && !befores.some((c) => GLUEY.test(c)))
    deSpaceBeforeArg.add(key);
  if (afters.some((c) => SPACE.test(c)) && !afters.some((c) => GLUEY.test(c)))
    deSpaceAfterArg.add(key);
}

it("de baseline covers the plural keys this test is about", () => {
  // Sanity: de does use whitespace-delimited # (14 keys at time of writing).
  if (deHashSpacedKeys.size < 5 || deSpaceAfterArg.size < 3) {
    throw new Error(
      `de baseline unexpectedly small: hash=${deHashSpacedKeys.size}, after=${deSpaceAfterArg.size}`
    );
  }
});

describe("ICU spacing matches de (plural '#' and argument edges)", () => {
  for (const locale of locales) {
    if (locale === "de") continue;
    const entries = collectEntries(loadBundle(locale));

    describe(`${locale}.json`, () => {
      it("never glues '#' to a letter where de spaces it", () => {
        const violations: string[] = [];
        for (const { key, value } of entries) {
          if (!deHashSpacedKeys.has(key)) continue;
          const ast = tryParse(value);
          if (!ast) continue;
          for (const p of poundNeighbors(ast)) {
            if (
              (p.left !== null && GLUEY.test(p.left)) ||
              (p.right !== null && GLUEY.test(p.right))
            ) {
              violations.push(`${key}: "${value}"`);
              break;
            }
          }
        }
        if (violations.length > 0) {
          throw new Error(
            `${violations.length} glued-# message(s) in ${locale}.json (de delimits # with whitespace):\n  ${violations.join("\n  ")}`
          );
        }
      });

      it("never glues a letter against a plural/select argument where de has a space", () => {
        const violations: string[] = [];
        for (const { key, value } of entries) {
          const checkBefore = deSpaceBeforeArg.has(key);
          const checkAfter = deSpaceAfterArg.has(key);
          if (!checkBefore && !checkAfter) continue;
          const ast = tryParse(value);
          if (!ast) continue;
          for (const e of argEdgeNeighbors(ast)) {
            if (
              (checkBefore && e.before !== null && GLUEY.test(e.before)) ||
              (checkAfter && e.after !== null && GLUEY.test(e.after))
            ) {
              violations.push(`${key}: "${value}"`);
              break;
            }
          }
        }
        if (violations.length > 0) {
          throw new Error(
            `${violations.length} argument-glue message(s) in ${locale}.json (de separates with whitespace):\n  ${violations.join("\n  ")}`
          );
        }
      });
    });
  }
});
