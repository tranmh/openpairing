/**
 * SwtOverwriteDialog (swt-overwrite-dialog.tsx) and its pieces — wiring by
 * source scan (no jsdom, like swt-import-dialog.test.ts); requests pinned by
 * swt-overwrite-api.test.ts, decisions by swt-overwrite-logic.test.ts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (f: string) => readFileSync(join(__dirname, "..", f), "utf-8");
const SRC = read("swt-overwrite-dialog.tsx");
const IMPORT = read("swt-import-dialog.tsx");

describe("SwtOverwriteDialog", () => {
  it("previews on file choice and never reads the binary as text", () => {
    expect(SRC).toMatch(/previewSwtOverwrite\(tournamentId, next\)/);
    expect(SRC).not.toMatch(/\.text\(\)/);
    expect(SRC).not.toContain("FileReader");
    expect(SRC).not.toMatch(/\bfetch\(/);
    expect(SRC).toContain('accept=".swt,.SWT"');
    expect(SRC).toContain('aria-label={t("fileLabel")}');
  });

  it("updates with every confirmation the preview listed, through the block runner", () => {
    expect(SRC).toMatch(/runWithBlocks\(\s*\(acks\) => applySwtOverwrite\(tournamentId, file, acks\)/);
    expect(SRC).toContain("acksOf(preview.confirmations)");
  });

  it("shows explained refusals in place and offers the import as a new tournament", () => {
    expect(SRC).toContain("<SwtRefusalPanel refusal={refusal} />");
    expect(SRC).toContain('workaround.id !== "importSwtAsNewTournament"');
    expect(SRC).toContain("importSwtFile(");
  });

  it("keeps the dialog open on Update (a plain button, not the closing action)", () => {
    expect(SRC).not.toContain("AlertDialogAction");
  });

  it("disables Update without a change", () => {
    expect(SRC).toMatch(/const canUpdate = Boolean\(file && preview && !preview\.unchanged && !loading\)/);
  });
});

describe("both SWT dialogs explain the expected file", () => {
  it("renders the help in the create and the update dialog", () => {
    expect(IMPORT).toContain("<SwtFileHelp />");
    expect(SRC).toContain("<SwtFileHelp update />");
    expect(IMPORT).toContain("<SwtRefusalPanel refusal={refusal} />");
  });
});
