import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import en from "../../../messages/en.json";
// Component entries expand to their extracted siblings (src/test/read-component-sources.ts).
import { readComponentSources } from "@/test/read-component-sources";

/**
 * Recursively collect all leaf keys from a nested object.
 */
function collectKeys(obj: Record<string, unknown>, prefix = ""): Set<string> {
  const keys = new Set<string>();
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      for (const k of collectKeys(value as Record<string, unknown>, fullKey)) {
        keys.add(k);
      }
    } else {
      keys.add(fullKey);
    }
  }
  return keys;
}

/**
 * Get all keys under a namespace.
 */
function getNamespaceKeys(namespace: string): Set<string> {
  const ns = (en as Record<string, unknown>)[namespace];
  if (!ns || typeof ns !== "object") return new Set();
  return collectKeys(ns as Record<string, unknown>);
}

/**
 * Extract translation keys from a source file for a given translator variable name.
 * Matches patterns like: t("key"), t('key'), tc("key")
 */
function extractKeysFromSource(
  source: string,
  varName: string
): string[] {
  const pattern = new RegExp(`${varName}\\(["']([\\w.]+)["']`, "g");
  const keys: string[] = [];
  let match;
  while ((match = pattern.exec(source)) !== null) {
    keys.push(match[1]);
  }
  return keys;
}

function readFile(relativePath: string): string {
  return fs.readFileSync(
    path.resolve(__dirname, "../../../", relativePath),
    "utf-8"
  );
}

describe("translation key usage in components", () => {
  it("tournament-form.tsx uses only valid tournament/common/tabs keys", () => {
    const source = readComponentSources("src/components/tournament/tournament-form.tsx");

    // Extract translator calls for each namespace used
    const tKeys = extractKeysFromSource(source, "\\bt\\b");
    const tcKeys = extractKeysFromSource(source, "tc");
    const tTabsKeys = extractKeysFromSource(source, "tTabs");
    const tTypeKeys = extractKeysFromSource(source, "tType");
    const tTcKeys = extractKeysFromSource(source, "tTc");
    const tSortKeys = extractKeysFromSource(source, "tSort");

    const tournamentKeys = getNamespaceKeys("tournament");
    const commonKeys = getNamespaceKeys("common");
    const tabsKeys = getNamespaceKeys("tabs");
    const tournamentTypeKeys = getNamespaceKeys("tournamentType");
    const timeControlTypeKeys = getNamespaceKeys("timeControlType");
    const sortingDisplayKeys = getNamespaceKeys("sortingDisplay");

    for (const key of tKeys) {
      expect(
        tournamentKeys.has(key),
        `tournament.${key} not found in en.json`
      ).toBe(true);
    }
    for (const key of tcKeys) {
      expect(
        commonKeys.has(key),
        `common.${key} not found in en.json`
      ).toBe(true);
    }
    for (const key of tTabsKeys) {
      expect(
        tabsKeys.has(key),
        `tabs.${key} not found in en.json`
      ).toBe(true);
    }
    for (const key of tTypeKeys) {
      expect(
        tournamentTypeKeys.has(key),
        `tournamentType.${key} not found in en.json`
      ).toBe(true);
    }
    for (const key of tTcKeys) {
      expect(
        timeControlTypeKeys.has(key),
        `timeControlType.${key} not found in en.json`
      ).toBe(true);
    }
    for (const key of tSortKeys) {
      expect(
        sortingDisplayKeys.has(key),
        `sortingDisplay.${key} not found in en.json`
      ).toBe(true);
    }
  });

  it("email-templates.ts uses only valid email namespace keys", () => {
    const source = readFile("src/lib/email-templates.ts");
    const tKeys = extractKeysFromSource(source, "t");
    const emailKeys = getNamespaceKeys("email");

    for (const key of tKeys) {
      expect(
        emailKeys.has(key),
        `email.${key} not found in en.json`
      ).toBe(true);
    }
  });

  // pairings-view.tsx and its siblings: covered, per file and per bound
  // namespace, by namespaced-key-existence.test.ts (every literal t("key") in
  // src/), which does not depend on where the pairing views' code lives.

  it("profile-claim form + page use only valid profileClaim keys", () => {
    // Both the client form and the server page (and confirm page) read from
    // the profileClaim namespace via useTranslations / getTranslations.
    // If any of them references a key not present in messages/en.json the
    // form will render the literal key path at runtime — that's a regression
    // we want to fail in CI, not in the wild.
    const profileClaimKeys = getNamespaceKeys("profileClaim");
    const sources = [
      readFile("src/app/public/profile/claim/profile-claim-form.tsx"),
      readFile("src/app/public/profile/claim/page.tsx"),
      readFile("src/app/public/profile/claim/confirm/page.tsx"),
    ];
    for (const source of sources) {
      // Both server (await getTranslations) and client (useTranslations)
      // bind to a `t` (or in the confirm page, `t = await getTranslations`).
      const tKeys = extractKeysFromSource(source, "\\bt\\b");
      for (const key of tKeys) {
        expect(
          profileClaimKeys.has(key),
          `profileClaim.${key} not found in en.json`
        ).toBe(true);
      }
    }
  });

  it("login page uses only valid auth/common keys", () => {
    const source = readFile("src/app/login/page.tsx");
    const tKeys = extractKeysFromSource(source, "\\bt\\b");
    const tcKeys = extractKeysFromSource(source, "tc");

    const authKeys = getNamespaceKeys("auth");
    const commonKeys = getNamespaceKeys("common");

    for (const key of tKeys) {
      expect(
        authKeys.has(key),
        `auth.${key} not found in en.json`
      ).toBe(true);
    }
    for (const key of tcKeys) {
      expect(
        commonKeys.has(key),
        `common.${key} not found in en.json`
      ).toBe(true);
    }
  });
});

describe("all namespaces referenced in code exist in translation files", () => {
  it("every useTranslations namespace has a matching top-level key in en.json", { timeout: 30000 }, () => {
    // Scan all tsx/ts files for useTranslations("xxx") calls
    const srcDir = path.resolve(__dirname, "../../");
    const files = findFiles(srcDir, /\.(tsx?|ts)$/);

    const namespaces = new Set<string>();
    const nsPattern = /useTranslations\(["'](\w+)["']\)/g;
    const nsPattern2 = /getTranslations\(["'](\w+)["']\)/g;

    for (const file of files) {
      if (file.includes("__tests__") || file.includes("node_modules")) continue;
      const content = fs.readFileSync(file, "utf-8");
      let match;
      while ((match = nsPattern.exec(content)) !== null) {
        namespaces.add(match[1]);
      }
      while ((match = nsPattern2.exec(content)) !== null) {
        namespaces.add(match[1]);
      }
    }

    const topLevelKeys = new Set(Object.keys(en));
    const missing = [...namespaces].filter((ns) => !topLevelKeys.has(ns));

    if (missing.length > 0) {
      throw new Error(
        `Translation namespaces used in code but missing from en.json:\n  ${missing.join("\n  ")}`
      );
    }
  });
});

function findFiles(dir: string, pattern: RegExp): string[] {
  const results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      results.push(...findFiles(fullPath, pattern));
    } else if (pattern.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}
