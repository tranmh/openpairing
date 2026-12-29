import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * ImportBackupDialog (import-backup-dialog.tsx) — client-side preview +
 * upload of a tournament backup JSON to create a NEW tournament. Zero prior
 * coverage. Covers the non-buggy parts of the flow (the disabled-button gap
 * on invalid-JSON selection is tracked separately as RISK-037, shared with
 * its near-identical sibling restore-backup-dialog.tsx, in
 * backup-json-validation-bug.test.ts).
 *
 * No jsdom/@testing-library/react configured — source-text scan (see
 * convert-type-button.test.ts header for why).
 */

const SRC = readFileSync(
  join(__dirname, "..", "import-backup-dialog.tsx"),
  "utf-8",
);

describe("ImportBackupDialog — file preview parsing", () => {
  it("derives the preview name/player-count from the parsed JSON, defaulting to \"Unknown\"/0 for a missing tournament/players key", () => {
    expect(SRC).toMatch(/name: data\.tournament\?\.name \?\? "Unknown",/);
    expect(SRC).toMatch(/players: data\.players\?\.length \?\? 0,/);
  });

  it("shows a translated invalid-JSON error and clears any stale preview on parse failure", () => {
    expect(SRC).toMatch(/setError\(tt\("invalidJsonFile"\)\);/);
    expect(SRC).toMatch(/setPreview\(null\);/);
  });
});

describe("ImportBackupDialog — handleImport request lifecycle (creates a NEW tournament, unlike restore)", () => {
  const fnStart = SRC.indexOf("async function handleImport() {");
  const body = SRC.slice(fnStart, SRC.indexOf("\n  }", fnStart) + 4);

  it("bails out with no request if no file is selected", () => {
    expect(body).toMatch(/if \(!file\) return;/);
  });

  it("posts to the tournament-creation import endpoint, distinct from restore's per-tournament endpoint", () => {
    // apiFetch call (docs/plans/client-api-fetch-sweep-guide.md).
    expect(body).toMatch(/apiFetch<\{ id: string \}>\("\/api\/tournaments\/import", \{\s*method: "POST",\s*body: data,/);
  });

  it("navigates to the newly-created tournament's own page using the response id, then refreshes", () => {
    expect(body).toMatch(
      /router\.push\(`\/tournaments\/\$\{result\.id\}`\);\s*router\.refresh\(\);/,
    );
  });

  it("surfaces the server's error message (with a translated fallback) on a non-ok response", () => {
    expect(body).toMatch(/setError\(res\.error \|\| tc\("actionFailed"\)\);/);
  });

  it("catches a thrown error (e.g. file.text()/JSON.parse failure) with a distinct translated message", () => {
    expect(body).toMatch(/\} catch \{\s*setError\(tt\("failedToReadFile"\)\);\s*\}/);
  });

  it("always clears the loading flag in a finally block regardless of outcome", () => {
    expect(body).toMatch(/\} finally \{\s*setLoading\(false\);\s*\}/);
  });
});
