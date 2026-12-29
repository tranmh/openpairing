import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// ─── Batch 30 audit: RISK-037 — Restore/Import button stays enabled after ─
// an invalid backup file is selected, on BOTH restore-backup-dialog.tsx and
// import-backup-dialog.tsx (identical copy-pasted logic in both files) ─────
//
// handleFileChange calls `setFile(f)` unconditionally, BEFORE the async
// FileReader callback has parsed the file as JSON:
//
//   function handleFileChange(e) {
//     const f = e.target.files?.[0];
//     if (!f) return;
//     setFile(f);              // <- file is set immediately, sight unseen
//     setError(null);
//     const reader = new FileReader();
//     reader.onload = (ev) => {
//       try {
//         const data = JSON.parse(ev.target?.result as string);
//         setPreview({ ... });
//       } catch {
//         setError(tt("invalidJsonFile"));   // <- error set, but `file` stays truthy
//         setPreview(null);
//       }
//     };
//     reader.readAsText(f);
//   }
//
// Both dialogs' confirm button uses `disabled={!file || loading}` — neither
// consults `error` or `preview`. So after selecting a non-JSON (or malformed
// JSON) file: the error banner shows "Invalid JSON file", the preview panel
// disappears, but the Restore/Import button remains clickable. Clicking it
// re-reads and re-parses the same file in handleRestore/handleImport, fails
// again, and shows a SECOND, differently-worded error (tt("failedToReadFile"))
// instead of simply being disabled. No data corruption results (both
// handlers' own try/catch still block the fetch call on parse failure) —
// this is a UX confirmation gap, not a crash or data-loss bug: a user
// selecting a bad file gets a clickable dead-end button and a confusing
// two-step failure instead of an immediately-disabled control.
//
// Reachable with realistic input (any arbiter picking the wrong file from a
// file picker, or a corrupted/truncated backup download) — not a degenerate
// prop. Flagged RISKY per this batch's rule 2 (a fix changes visible button
// state/behavior) rather than fixed inline.
//
// Suggested fix: gate `disabled` on `!file || loading || !preview || !!error`
// (or clear `file` back to null in the catch branch) in BOTH files so the
// button reflects "no valid parsed backup selected yet". Flip both it.fails
// and delete the "current behavior pin" tests below once fixed.

const SURFACES = [
  { name: "RestoreBackupDialog", file: "restore-backup-dialog.tsx", action: "handleRestore" },
  { name: "ImportBackupDialog", file: "import-backup-dialog.tsx", action: "handleImport" },
];

for (const { name, file, action } of SURFACES) {
  const SRC = readFileSync(join(__dirname, "..", file), "utf-8");

  describe(`${name} — confirm button reflects parse-validity (RISK-037)`, () => {
    it.fails(
      `disables the ${action} action when the selected file failed JSON preview parsing`,
      () => {
        // Correct behavior would consult the preview/error state produced by
        // handleFileChange's JSON.parse, not just file-presence + loading.
        expect(SRC).toMatch(
          /disabled=\{!file \|\| loading \|\| !preview \|\| !!error\}/,
        );
      },
    );

    it("current behavior pin: disabled only checks !file and loading — parse failure (error/preview) is not consulted (delete when RISK-037 is fixed)", () => {
      expect(SRC).toMatch(/disabled=\{!file \|\| loading\}/);
    });

    it("root cause: setFile(f) runs synchronously before the async FileReader validates JSON, so `file` is truthy even for an unparseable file", () => {
      const fnStart = SRC.indexOf(
        "function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {",
      );
      expect(fnStart).toBeGreaterThan(-1);
      const setFileIdx = SRC.indexOf("setFile(f);", fnStart);
      const readerIdx = SRC.indexOf("const reader = new FileReader();", fnStart);
      expect(setFileIdx).toBeGreaterThan(fnStart);
      expect(setFileIdx).toBeLessThan(readerIdx);
    });
  });
}
