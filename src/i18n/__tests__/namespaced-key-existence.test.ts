import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join, relative } from "path";
import en from "../../../messages/en.json";

/**
 * Repo-wide guard against translation keys that do not exist in the
 * namespace their translator is bound to (e.g. `t = getTranslations("player")`
 * followed by `t("tournamentPlayers")` when the key only lives under
 * `pageTitle`). next-intl renders the raw dotted key in that case — exactly
 * what an arbiter saw as "player.tournamentPlayers" on the players page.
 *
 * Heuristic, source-level scan:
 *   - bindings: `const|let X = [await] useTranslations|getTranslations("ns")`
 *     (also the `{ locale, namespace: "ns" }` object form);
 *   - calls: `X("literal")`, `X.rich("literal", …)`, `X.markup(…)`, `X.raw(…)`
 *     where the literal is the WHOLE first argument (dynamic keys such as
 *     `t("prefix" + x)` or template literals are skipped);
 *   - scope: a call resolves to the closest preceding binding of the same
 *     name in the file. This models the common pattern of `generateMetadata`
 *     and the page body each binding their own `t` to different namespaces.
 */

const ROOT = join(__dirname, "..", "..", "..");
const SRC = join(ROOT, "src");

function hasKey(ns: string, key: string): boolean {
  let node: unknown = en;
  for (const part of (ns ? `${ns}.${key}` : key).split(".")) {
    if (node && typeof node === "object" && part in (node as Record<string, unknown>)) {
      node = (node as Record<string, unknown>)[part];
    } else {
      return false;
    }
  }
  return true;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "generated") continue;
      walk(p, out);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      out.push(p);
    }
  }
  return out;
}

const BINDING_RE =
  /(?:const|let)\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:["']([\w.]+)["']|\{[^}]*?namespace:\s*["']([\w.]+)["'][^}]*\})?\s*\)/g;

interface Binding {
  name: string;
  ns: string;
  pos: number;
}

export function findMissingKeys(source: string): string[] {
  const bindings: Binding[] = [];
  for (const m of source.matchAll(BINDING_RE)) {
    bindings.push({ name: m[1]!, ns: m[2] ?? m[3] ?? "", pos: m.index! });
  }
  if (bindings.length === 0) return [];

  const missing: string[] = [];
  for (const name of new Set(bindings.map((b) => b.name))) {
    const callRe = new RegExp(
      `(?<![\\w.])${name}(?:\\.(?:rich|markup|raw))?\\(\\s*["']([\\w.-]+)["']\\s*[,)]`,
      "g"
    );
    for (const c of source.matchAll(callRe)) {
      const binding = bindings
        .filter((b) => b.name === name && b.pos < c.index!)
        .pop();
      if (!binding) continue;
      if (!hasKey(binding.ns, c[1]!)) {
        missing.push(`${name}("${c[1]}") → ${binding.ns ? `${binding.ns}.` : ""}${c[1]}`);
      }
    }
  }
  return missing;
}

describe("namespaced translation keys exist in en.json", () => {
  it("detects a key looked up in the wrong namespace (self-test)", () => {
    const src = `
      export async function generateMetadata() {
        const t = await getTranslations("pageTitle");
        return { title: t("tournamentPlayers") };
      }
      export default async function Page() {
        const t = await getTranslations("player");
        return <h2>{t("tournamentPlayers")}</h2>;
      }
    `;
    expect(findMissingKeys(src)).toEqual([
      't("tournamentPlayers") → player.tournamentPlayers',
    ]);
  });

  it("ignores dynamic keys", () => {
    const src = `const tw = useTranslations("wizard"); tw("expected" + suffix); tw(\`x\${y}\`);`;
    expect(findMissingKeys(src)).toEqual([]);
  });

  it("every literal t(\"key\") call in src/ resolves in its bound namespace", () => {
    const failures: string[] = [];
    for (const file of walk(SRC)) {
      for (const miss of findMissingKeys(readFileSync(file, "utf-8"))) {
        failures.push(`${relative(ROOT, file)}: ${miss}`);
      }
    }
    expect(failures).toEqual([]);
  });
});

/**
 * The API route helpers (src/lib/api/route.ts) take messages as `{ ns, key }`
 * object literals instead of translator calls, e.g.
 * `validate(schema, body, { ns: "common", key: "validationFailed" })`.
 * Check those keys too, so a typo cannot hide behind the object form.
 */
const MSG_RE = /\{\s*ns:\s*["']([\w.]+)["']\s*,\s*key:\s*["']([\w.-]+)["']/g;

export function findMissingMsgKeys(source: string): string[] {
  const missing: string[] = [];
  for (const m of source.matchAll(MSG_RE)) {
    if (!hasKey(m[1]!, m[2]!)) missing.push(`{ ns: "${m[1]}", key: "${m[2]}" }`);
  }
  return missing;
}

describe("route-helper { ns, key } messages exist in en.json", () => {
  it("detects a missing key (self-test)", () => {
    const src = `validate(s, b, { ns: "common", key: "validationFailed" }); readJson(r, { ns: "apiError", key: "noSuchKey" });`;
    expect(findMissingMsgKeys(src)).toEqual(['{ ns: "apiError", key: "noSuchKey" }']);
  });

  it("every { ns, key } literal under src/app/api and src/lib/api resolves", () => {
    const failures: string[] = [];
    for (const dir of [join(SRC, "app", "api"), join(SRC, "lib", "api")]) {
      for (const file of walk(dir)) {
        for (const miss of findMissingMsgKeys(readFileSync(file, "utf-8"))) {
          failures.push(`${relative(ROOT, file)}: ${miss}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });
});
