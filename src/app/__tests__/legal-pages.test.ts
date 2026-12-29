import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import en from "../../../messages/en.json";
import de from "../../../messages/de.json";

const repoRoot = path.resolve(__dirname, "../../../");
const impressumSource = fs.readFileSync(
  path.join(repoRoot, "src/app/impressum/page.tsx"),
  "utf-8"
);
const datenschutzSource = fs.readFileSync(
  path.join(repoRoot, "src/app/datenschutz/page.tsx"),
  "utf-8"
);

const enLegal = (en as unknown as Record<string, Record<string, Record<string, string>>>)
  .legal;
const deLegal = (de as unknown as Record<string, Record<string, Record<string, string>>>)
  .legal;

/**
 * Extract literal t("key") and t.rich("key", ...) calls from source.
 * Does not match template-literal keys like t(`${s}Heading`).
 */
function extractLiteralTKeys(source: string): string[] {
  const pattern = /\bt(?:\.rich)?\(\s*["']([\w.]+)["']/g;
  const keys = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(source)) !== null) {
    keys.add(m[1]);
  }
  return [...keys];
}

/**
 * Extract the string array passed to a `const SECTIONS = [...] as const` declaration.
 * Returns the literal section identifiers like ["s1", "s2", ...].
 */
function extractSectionsArray(source: string): string[] {
  const match = source.match(
    /const\s+SECTIONS\s*=\s*\[([\s\S]*?)\]\s*as\s+const/
  );
  if (!match) return [];
  return [...match[1].matchAll(/["'](\w+)["']/g)].map((m) => m[1]);
}

describe("/impressum page translation keys", () => {
  it("imports namespace 'legal.impressum'", () => {
    expect(impressumSource).toMatch(
      /getTranslations\(\s*["']legal\.impressum["']\s*\)/
    );
  });

  const referencedKeys = extractLiteralTKeys(impressumSource);

  it("references at least one t() key", () => {
    expect(referencedKeys.length).toBeGreaterThan(0);
  });

  it("every referenced key exists in en.json under legal.impressum", () => {
    expect(enLegal).toBeDefined();
    expect(enLegal.impressum).toBeDefined();
    for (const key of referencedKeys) {
      expect(
        enLegal.impressum,
        `legal.impressum.${key} missing from en.json`
      ).toHaveProperty(key);
    }
  });

  it("every referenced key exists in de.json under legal.impressum", () => {
    expect(deLegal).toBeDefined();
    expect(deLegal.impressum).toBeDefined();
    for (const key of referencedKeys) {
      expect(
        deLegal.impressum,
        `legal.impressum.${key} missing from de.json`
      ).toHaveProperty(key);
    }
  });
});

describe("/datenschutz page translation keys", () => {
  it("imports namespace 'legal.datenschutz'", () => {
    expect(datenschutzSource).toMatch(
      /getTranslations\(\s*["']legal\.datenschutz["']\s*\)/
    );
  });

  const literalKeys = extractLiteralTKeys(datenschutzSource);
  const sections = extractSectionsArray(datenschutzSource);
  const dynamicKeys = sections.flatMap((s) => [`${s}Heading`, `${s}Content`]);
  const allKeys = [...new Set([...literalKeys, ...dynamicKeys])];

  it("declares a non-empty SECTIONS array", () => {
    expect(sections.length).toBeGreaterThan(0);
  });

  it("SECTIONS covers s1 through s18", () => {
    expect(sections).toEqual([
      "s1",
      "s2",
      "s3",
      "s4",
      "s5",
      "s6",
      "s7",
      "s8",
      "s9",
      "s10",
      "s11",
      "s12",
      "s13",
      "s14",
      "s15",
      "s16",
      "s17",
      "s18",
    ]);
  });

  it("every section key (Heading + Content) exists in en.json under legal.datenschutz", () => {
    expect(enLegal.datenschutz).toBeDefined();
    for (const key of allKeys) {
      expect(
        enLegal.datenschutz,
        `legal.datenschutz.${key} missing from en.json`
      ).toHaveProperty(key);
    }
  });

  it("every section key (Heading + Content) exists in de.json under legal.datenschutz", () => {
    expect(deLegal.datenschutz).toBeDefined();
    for (const key of allKeys) {
      expect(
        deLegal.datenschutz,
        `legal.datenschutz.${key} missing from de.json`
      ).toHaveProperty(key);
    }
  });

  it("messages do not contain orphan section keys not used by the page", () => {
    const enKeys = Object.keys(enLegal.datenschutz);
    const sectionPattern = /^s(\d+)(Heading|Content)$/;
    const orphans = enKeys
      .filter((k) => sectionPattern.test(k))
      .filter((k) => !allKeys.includes(k));
    expect(orphans).toEqual([]);
  });
});

describe("legal namespace integrity", () => {
  it("operator name is identical across DE and EN (proper noun)", () => {
    expect(enLegal.impressum.providerName).toBe(deLegal.impressum.providerName);
  });

  it("contact email is identical across DE and EN", () => {
    expect(enLegal.impressum.contactEmail).toBe(deLegal.impressum.contactEmail);
  });

  it("phone number is identical across DE and EN", () => {
    expect(enLegal.impressum.contactPhone).toBe(deLegal.impressum.contactPhone);
  });

  it("street address is identical across DE and EN", () => {
    expect(enLegal.impressum.providerStreet).toBe(
      deLegal.impressum.providerStreet
    );
  });
});
