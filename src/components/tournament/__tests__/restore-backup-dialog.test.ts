import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * RestoreBackupDialog (restore-backup-dialog.tsx) — client-side preview +
 * upload of a tournament backup JSON. Zero prior coverage. Covers the
 * non-buggy parts of the flow (the disabled-button gap on invalid-JSON
 * selection is tracked separately as RISK-037 in
 * restore-backup-dialog-json-validation-bug.test.ts).
 *
 * No jsdom/@testing-library/react configured — source-text scan (see
 * convert-type-button.test.ts header for why).
 */

const SRC = readFileSync(
  join(__dirname, "..", "restore-backup-dialog.tsx"),
  "utf-8",
);

describe("RestoreBackupDialog — file preview parsing", () => {
  it("derives the preview name/player-count from the parsed JSON, defaulting to \"Unknown\"/0 for a missing tournament/players key", () => {
    expect(SRC).toMatch(/name: data\.tournament\?\.name \?\? "Unknown",/);
    expect(SRC).toMatch(/players: data\.players\?\.length \?\? 0,/);
  });

  it("clears any prior error as soon as a new file is chosen (stale error doesn't linger on a fresh valid file)", () => {
    const fnStart = SRC.indexOf(
      "function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {",
    );
    const body = SRC.slice(fnStart, SRC.indexOf("\n  }", fnStart) + 4);
    expect(body).toMatch(/setError\(null\);/);
  });

  it("shows a translated invalid-JSON error and clears any stale preview on parse failure", () => {
    expect(SRC).toMatch(/setError\(tt\("invalidJsonFile"\)\);/);
    expect(SRC).toMatch(/setPreview\(null\);/);
  });

  it("renders the preview panel only when preview is non-null", () => {
    expect(SRC).toMatch(/\{preview && \(/);
  });
});

describe("RestoreBackupDialog — handleRestore request lifecycle", () => {
  const fnStart = SRC.indexOf("async function handleRestore() {");
  const body = SRC.slice(fnStart, SRC.indexOf("\n  }", fnStart) + 4);

  it("bails out with no request if no file is selected (mirrors the disabled-button guard)", () => {
    expect(body).toMatch(/if \(!file\) return;/);
  });

  it("re-parses the file's own text as JSON and posts the parsed object as the request body", () => {
    expect(body).toMatch(/const text = await file\.text\(\);/);
    expect(body).toMatch(/const data = JSON\.parse\(text\);/);
    // The request (POST …/restore with the parsed object as its JSON body) is
    // pinned in restore-backup-api.test.ts.
    expect(body).toMatch(/await restoreFromUpload\(tournamentId, data\);/);
  });

  it("clears file/preview and refreshes the router only on success", () => {
    expect(body).toMatch(
      // Team leagues, Phase 5 review m21: the restore's notes are shown first.
      /if \(res\.ok\) \{\s*setFile\(null\);\s*setPreview\(null\);\s*showRestoreNotes\(res\.data\?\.restoreNotes, tn\);\s*router\.refresh\(\);\s*\} else \{/,
    );
  });

  it("surfaces the server's error message (with a translated fallback) on a non-ok response", () => {
    expect(body).toMatch(/setError\(res\.error \|\| tc\("actionFailed"\)\);/);
  });

  it("opens the explained-block dialog for a 409 block instead of the inline error", () => {
    expect(body).toMatch(/const block = res\.status === 409 \? blockOf\(res\.body\) : null;/);
    expect(body).toMatch(/blocked\.present\(/);
  });

  it("accepting the block resends the same file with its acknowledgement (RESTORE_OTHER_TOURNAMENT)", () => {
    expect(body).toMatch(/retry: \(acks\) => retryRestore\(data, acks\)/);
    expect(SRC).toMatch(/await restoreFromUpload\(tournamentId, data, acks\);/);
  });

  it("catches a thrown error (e.g. file.text()/JSON.parse failure) with a distinct translated message from the preview-stage error", () => {
    expect(body).toMatch(/\} catch \{\s*setError\(tt\("failedToReadFile"\)\);\s*\}/);
  });

  it("always clears the loading flag in a finally block regardless of outcome", () => {
    expect(body).toMatch(/\} finally \{\s*setLoading\(false\);\s*\}/);
  });

  it("labels the confirm action with the in-progress copy while loading", () => {
    expect(SRC).toMatch(
      /<AlertDialogAction onClick=\{handleRestore\} disabled=\{!file \|\| loading\}>\s*\{loading \? tt\("restoring"\) : tt\("restoreBackup"\)\}/,
    );
  });
});
