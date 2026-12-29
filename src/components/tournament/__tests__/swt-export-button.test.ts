/**
 * SwtExportButton (swt-export-button.tsx) — "Export SWT" on the tournament
 * overview (docs/plans/swt-team-and-export.md, Phase 5). The requests are
 * pinned by swt-export-api.test.ts; the component's wiring by source scan (no
 * jsdom, see swt-import-dialog.test.ts) and its messages against all 31
 * bundles.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const SRC = readFileSync(join(__dirname, "..", "swt-export-button.tsx"), "utf-8");
const MESSAGES = join(__dirname, "..", "..", "..", "..", "messages");

describe("SwtExportButton — flow", () => {
  const fnStart = SRC.indexOf("async function handleClick() {");
  const body = SRC.slice(fnStart, SRC.indexOf("\n  }\n", fnStart) + 4);

  it("asks the route first (?check=1 through apiFetch) and never downloads blind", () => {
    expect(body).toMatch(/await checkSwtExport\(\{ tournamentId, stageId \}\)/);
    expect(body).not.toContain("window.location");
    expect(SRC).not.toMatch(/\bfetch\(/);
  });

  it("shows the server's message (translated fallback) as a toast when the check fails", () => {
    expect(body).toMatch(/toast\.error\(res\.error \|\| t\("exportSwtCheckFailed"\)\)/);
    expect(body).toMatch(/\} catch \{\s*toast\.error\(t\("exportSwtCheckFailed"\)\);/);
    expect(SRC).not.toMatch(/\balert\(/);
  });

  it("downloads only from the dialog's Download button, as the other export buttons do", () => {
    expect(SRC).toMatch(/window\.location\.assign\(swtExportUrl\(\{ tournamentId, stageId \}\)\)/);
    expect(SRC).toMatch(/<AlertDialogAction onClick=\{download\}/);
  });

  it("states that the export is experimental and filters the notes through displayedSwtNotes", () => {
    expect(SRC).toContain('<AlertDialogDescription>{t("exportSwtExperimental")}</AlertDialogDescription>');
    expect(SRC).toContain("displayedSwtNotes(file.notes)");
    expect(SRC).not.toContain("UNPROVEN_FIELDS:");
  });
});

describe("SwtExportButton — messages", () => {
  const literal = [...SRC.matchAll(/\bt\("([A-Za-z]+)"/g)].map((m) => m[1]);
  const labels = [...SRC.matchAll(/: "(exportSwtNote[A-Za-z]+)"/g)].map((m) => m[1]);
  const keys = [...new Set([...literal, ...labels])];

  it("uses the tournament namespace with one label per displayed note code", () => {
    expect(SRC).toContain('useTranslations("tournament")');
    expect(labels).toHaveLength(4);
    expect(keys.length).toBeGreaterThan(10);
  });

  for (const file of readdirSync(MESSAGES).filter((f) => f.endsWith(".json"))) {
    it(`${file} has every key of the button and the dialog, the tooltip and the route's errors`, () => {
      const bundle = JSON.parse(readFileSync(join(MESSAGES, file), "utf-8"));
      for (const key of keys) expect(bundle.tournament?.[key], `${file}: tournament.${key}`).toBeTruthy();
      expect(bundle.tournament.exportSwt, file).toBeTruthy();
      expect(bundle.tournament.exportSwtGroup, file).toContain("{group}");
      expect(bundle.arbiterHelp?.overview?.exportSwt, file).toBeTruthy();
      for (const key of [
        "swtExportTypeUnsupported",
        "swtExportStageRequired",
        "swtExportStageInvalid",
        "swtExportStageNotFound",
        "swtExportStageNotExportable",
        "swtExportGroupNotFound",
        "swtExportNothingToExport",
      ]) {
        expect(bundle.apiError?.[key], `${file}: apiError.${key}`).toBeTruthy();
      }
    });
  }
});
