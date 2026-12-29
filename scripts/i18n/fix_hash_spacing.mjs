// One-off repair for MT damage shipped by the old `#`-restore in
// translate_lib.py: it restored the protected ICU `#` with
// re.sub(r"\s*QHASHQ\s*", "#", …), eating the surrounding spaces
// ("Varování#" → renders "Varování3"), and translators trimmed a literal's
// edge whitespace, gluing text against plural/select braces ("…}}word",
// "word{…").
//
// Rule (de is the source of truth, mirrored by
// src/i18n/__tests__/icu-plural-spacing.test.ts): wherever de delimits `#`
// with whitespace inside plural branches, or separates a plural/select
// argument from the surrounding literal with whitespace, insert the missing
// space in the target wherever a letter/digit is glued directly against it.
// Characters from space-less scripts (Han, Hiragana, Katakana, Hangul) are
// left alone — zh/ja legitimately write "#警告".
//
// Hand-maintained locales (de/en source, fr/ro hand-translated) are never
// touched. Run from the repo root: node scripts/i18n/fix_hash_spacing.mjs
import { readFileSync, writeFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { parse, TYPE } from "@formatjs/icu-messageformat-parser";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MSG = join(ROOT, "messages");

const LOCALES = [
  "ar", "hy", "az", "bs", "bg", "ca", "zh", "hr", "cs", "da", "fi",
  "el", "id", "it", "ja", "mk", "lt", "nl", "pl", "pt", "ru", "sr", "sk",
  "sv", "tr", "uk", "vi",
];

const GLUEY =
  /^(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{N}]$/u;
const SPACE = /^\s$/;

function tryParse(message, captureLocation = false) {
  try {
    return parse(message, { ignoreTag: false, captureLocation });
  } catch {
    return null;
  }
}

function collectLeaves(obj, prefix = "") {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v))
      out.push(...collectLeaves(v, p));
    else if (typeof v === "string") out.push([p, v]);
  }
  return out;
}

function setLeaf(obj, path, value) {
  const parts = path.split(".");
  let node = obj;
  for (const p of parts.slice(0, -1)) node = node[p];
  node[parts.at(-1)] = value;
}

/** Pound elements with their adjacent literal characters (and locations). */
function pounds(ast) {
  const out = [];
  const walk = (elements) => {
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (el.type === TYPE.pound) {
        const prev = elements[i - 1];
        const next = elements[i + 1];
        out.push({
          el,
          left: prev?.type === TYPE.literal ? prev.value.slice(-1) : null,
          right: next?.type === TYPE.literal ? next.value[0] : null,
        });
      } else if (el.type === TYPE.plural || el.type === TYPE.select) {
        for (const o of Object.values(el.options)) walk(o.value);
      } else if (el.type === TYPE.tag) {
        walk(el.children);
      }
    }
  };
  walk(ast);
  return out;
}

/** Plural/select arguments with the literal characters at their edges. */
function argEdges(ast) {
  const out = [];
  const walk = (elements) => {
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (el.type === TYPE.plural || el.type === TYPE.select) {
        const prev = elements[i - 1];
        const next = elements[i + 1];
        out.push({
          el,
          before: prev?.type === TYPE.literal ? prev.value.slice(-1) : null,
          after: next?.type === TYPE.literal ? next.value[0] : null,
        });
        for (const o of Object.values(el.options)) walk(o.value);
      } else if (el.type === TYPE.tag) {
        walk(el.children);
      }
    }
  };
  walk(ast);
  return out;
}

// ── de baseline ──────────────────────────────────────────────────────────────
const de = collectLeaves(JSON.parse(readFileSync(join(MSG, "de.json"), "utf8")));
const hashSpacedKeys = new Set();
const spaceBeforeArg = new Set();
const spaceAfterArg = new Set();
for (const [key, value] of de) {
  const ast = tryParse(value);
  if (!ast) continue;
  const ps = pounds(ast);
  if (
    ps.length > 0 &&
    ps.every(
      (p) =>
        (p.left === null || SPACE.test(p.left)) &&
        (p.right === null || !GLUEY.test(p.right))
    )
  )
    hashSpacedKeys.add(key);
  const edges = argEdges(ast);
  const befores = edges.map((e) => e.before).filter((c) => c !== null);
  const afters = edges.map((e) => e.after).filter((c) => c !== null);
  if (befores.some((c) => SPACE.test(c)) && !befores.some((c) => GLUEY.test(c)))
    spaceBeforeArg.add(key);
  if (afters.some((c) => SPACE.test(c)) && !afters.some((c) => GLUEY.test(c)))
    spaceAfterArg.add(key);
}

// ── repair ───────────────────────────────────────────────────────────────────
function repair(key, value) {
  const ast = tryParse(value, true);
  if (!ast) return value;
  const insertAt = new Set();

  if (hashSpacedKeys.has(key)) {
    for (const p of pounds(ast)) {
      if (p.left !== null && GLUEY.test(p.left))
        insertAt.add(p.el.location.start.offset);
      if (p.right !== null && GLUEY.test(p.right))
        insertAt.add(p.el.location.end.offset);
    }
  }
  for (const e of argEdges(ast)) {
    if (spaceBeforeArg.has(key) && e.before !== null && GLUEY.test(e.before))
      insertAt.add(e.el.location.start.offset);
    if (spaceAfterArg.has(key) && e.after !== null && GLUEY.test(e.after))
      insertAt.add(e.el.location.end.offset);
  }
  if (insertAt.size === 0) return value;

  let repaired = value;
  for (const off of [...insertAt].sort((a, b) => b - a))
    repaired = repaired.slice(0, off) + " " + repaired.slice(off);
  // never ship something the runtime parser would reject
  return tryParse(repaired) ? repaired : value;
}

let totalKeys = 0;
for (const loc of LOCALES) {
  const file = join(MSG, `${loc}.json`);
  const bundle = JSON.parse(readFileSync(file, "utf8"));
  const changed = [];
  for (const [key, value] of collectLeaves(bundle)) {
    const repaired = repair(key, value);
    if (repaired !== value) {
      setLeaf(bundle, key, repaired);
      changed.push(key);
    }
  }
  if (changed.length > 0) {
    writeFileSync(file, JSON.stringify(bundle, null, 2) + "\n");
    totalKeys += changed.length;
    console.log(`${loc}: repaired ${changed.length} key(s): ${changed.join(", ")}`);
  }
}
console.log(`fix_hash_spacing: repaired ${totalKeys} key(s) total`);
