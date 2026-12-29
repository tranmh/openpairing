import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import de from "../../../messages/de.json";

/**
 * generateMetadata() runs outside React, so a t("key") call that omits the
 * values object for an ICU message ("Jüngste mit {threshold}") is not caught
 * by types or the placeholder-parity tests — it throws FORMATTING_ERROR at
 * request time (regression: /public/players/milestones page title). This test
 * statically scans every generateMetadata body for argument-less t() calls
 * whose de.json message contains a top-level {placeholder}.
 */

const APP_DIR = join(__dirname, "..", "..", "app");

function collectPageFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectPageFiles(path));
    else if (entry.name.endsWith(".tsx")) files.push(path);
  }
  return files;
}

function lookupMessage(fullKey: string): string | null {
  let node: unknown = de;
  for (const part of fullKey.split(".")) {
    if (typeof node !== "object" || node === null) return null;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : null;
}

/** Slice each generateMetadata function body (up to the next top-level export). */
function generateMetadataBodies(source: string): string[] {
  const bodies: string[] = [];
  const re = /export async function generateMetadata/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const end = source.indexOf("\nexport", re.lastIndex);
    bodies.push(source.slice(match.index, end === -1 ? undefined : end));
  }
  return bodies;
}

describe("generateMetadata ICU placeholder usage", () => {
  it("never calls t(key) without values when the message has placeholders", () => {
    const violations: string[] = [];

    for (const file of collectPageFiles(APP_DIR)) {
      const source = readFileSync(file, "utf-8");
      if (!source.includes("generateMetadata")) continue;

      for (const body of generateMetadataBodies(source)) {
        // Map translator variables to their namespace.
        const nsMap = new Map<string, string>();
        for (const m of body.matchAll(
          /const (\w+) = await getTranslations\(\s*"([^"]+)"\s*\)/g
        )) {
          nsMap.set(m[1], m[2]);
        }

        // Argument-less calls on those translators: t("key")
        for (const m of body.matchAll(/\b(\w+)\(\s*"([^"]+)"\s*\)/g)) {
          const ns = nsMap.get(m[1]);
          if (!ns) continue;
          const message = lookupMessage(`${ns}.${m[2]}`);
          if (message && /\{\w+/.test(message)) {
            violations.push(
              `${file.slice(APP_DIR.length + 1)}: ${m[1]}("${m[2]}") — ` +
                `"${ns}.${m[2]}" needs values: ${JSON.stringify(message)}`
            );
          }
        }
      }
    }

    expect(violations, violations.join("\n")).toEqual([]);
  });
});
