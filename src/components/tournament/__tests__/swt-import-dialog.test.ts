/**
 * SwtImportDialog (swt-import-dialog.tsx) — the "Import SWT" dialog of the
 * tournaments page (docs/plans/swt-import.md, Phase 4). The request is pinned
 * by swt-import-api.test.ts; the dialog's wiring by source scan (no jsdom, see
 * convert-type-button.test.ts) and its messages against all 31 bundles.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const SRC = readFileSync(join(__dirname, "..", "swt-import-dialog.tsx"), "utf-8");
const MESSAGES = join(__dirname, "..", "..", "..", "..", "messages");

describe("SwtImportDialog — file input", () => {
  it("accepts .swt files and labels the input for screen readers", () => {
    expect(SRC).toContain('accept=".swt,.SWT"');
    expect(SRC).toContain('aria-label={t("fileLabel")}');
  });

  it("never reads the binary file as text", () => {
    expect(SRC).not.toMatch(/\.text\(\)/);
    expect(SRC).not.toContain("FileReader");
  });
});

describe("SwtImportDialog — handleImport", () => {
  const fnStart = SRC.indexOf("async function handleImport() {");
  const body = SRC.slice(fnStart, SRC.indexOf("\n  }\n", fnStart) + 4);

  it("bails out with no request if no file is selected", () => {
    expect(body).toMatch(/if \(!file\) return;/);
  });

  it("sends the file and options through importSwtFile (apiFetch, multipart)", () => {
    expect(body).toMatch(/importSwtFile\(\{ file, ratedFide, ratedNational, typeOverride \}\)/);
    expect(SRC).not.toMatch(/\bfetch\(/);
  });

  it("toasts success (with the warning count) and navigates to the new tournament", () => {
    expect(body).toMatch(/toast\.success\(t\("imported"\)/);
    expect(body).toMatch(/t\("warningsCount", \{ count: warningCount \}\)/);
    expect(body).toMatch(/router\.push\(`\/tournaments\/\$\{body\.id\}`\);\s*router\.refresh\(\);/);
    expect(SRC).not.toMatch(/\balert\(/);
  });

  it("shows the server's error (translated fallback) and a distinct message when the request throws", () => {
    // An explained refusal (400 with reason / where / expected / whatToDo) is shown as such.
    expect(body).toMatch(/const explained = refusalOf\(res\.body, res\.error \?\? tc\("actionFailed"\)\);/);
    expect(body).toMatch(/if \(explained\) setRefusal\(explained\);\s*else setError\(res\.error \?\? tc\("actionFailed"\)\);/);
    expect(body).toMatch(/\} catch \{\s*setError\(t\("failedRead"\)\);\s*\}/);
  });
});

describe("SwtImportDialog — type select", () => {
  it("defaults to the type the file declares and sends no override then", () => {
    expect(SRC).toMatch(/value=\{typeOverride \|\| TYPE_FROM_FILE\}/);
    expect(SRC).toMatch(/setTypeOverride\(!v \|\| v === TYPE_FROM_FILE \? "" : \(v as "SWISS" \| "ROUND_ROBIN"\)\)/);
    expect(SRC).toContain('<SelectItem value={TYPE_FROM_FILE}>{t("typeFromFile")}</SelectItem>');
  });
});

describe("SwtImportDialog — messages", () => {
  const keys = [...new Set([...SRC.matchAll(/\bt\("([A-Za-z]+)"/g)].map((m) => m[1]))];

  it("uses the swtImport namespace", () => {
    expect(SRC).toContain('useTranslations("swtImport")');
    expect(keys.length).toBeGreaterThan(10);
  });

  for (const file of readdirSync(MESSAGES).filter((f) => f.endsWith(".json"))) {
    it(`${file} has every swtImport key the dialog uses, and invalidSwtFile`, () => {
      const bundle = JSON.parse(readFileSync(join(MESSAGES, file), "utf-8"));
      for (const key of keys) expect(bundle.swtImport?.[key], `${file}: swtImport.${key}`).toBeTruthy();
      expect(bundle.apiError?.invalidSwtFile, file).toBeTruthy();
      expect(bundle.swtImport.description, file).toContain("SwissChess");
      expect(bundle.swtImport.description, file).toContain(".SWT");
    });
  }
});
