import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * DeleteTournamentDialog — the most destructive action in the app (hard
 * delete of a tournament + all players/rounds/pairings/registrations/backups).
 * Zero prior coverage despite gating a genuinely irreversible operation.
 * Pins the two-factor confirm gate: (1) must click "download backup first"
 * and (2) must type the exact publicSlug — either factor missing must keep
 * the destructive action disabled.
 *
 * No jsdom/@testing-library/react configured — source-text scan (see
 * convert-type-button.test.ts header for why).
 */

const SRC = readFileSync(
  join(__dirname, "..", "delete-tournament-dialog.tsx"),
  "utf-8",
);

describe("DeleteTournamentDialog — two-factor delete gate", () => {
  it("computes `matches` via strict equality against summary.publicSlug (no trim/case-fold that would weaken the confirmation)", () => {
    expect(SRC).toMatch(
      /const matches = summary !== null && typed === summary\.publicSlug;/,
    );
  });

  it("disables the destructive action unless BOTH hasDownloaded and matches are true", () => {
    expect(SRC).toMatch(
      /<AlertDialogAction\s+variant="destructive"\s+disabled=\{!hasDownloaded \|\| !matches\}/,
    );
  });

  it("only reveals the slug-confirmation input after the backup has been downloaded (can't skip straight to typing)", () => {
    const idx = SRC.indexOf('id="delete-slug-confirm"');
    expect(idx).toBeGreaterThan(-1);
    const guardIdx = SRC.lastIndexOf("{hasDownloaded && (", idx);
    expect(guardIdx).toBeGreaterThan(-1);
  });

  it("shows the slug mismatch hint only once the user has started typing (not on the pristine empty field)", () => {
    expect(SRC).toMatch(
      /\{typed\.length > 0 && !matches && \(\s*<p className="text-xs text-destructive">\{t\("slugMismatch"\)\}<\/p>/,
    );
  });
});

describe("DeleteTournamentDialog — impact summary gates the whole confirm flow", () => {
  it("shows a loading spinner (not the download/confirm UI) while summary is still null", () => {
    const branchIdx = SRC.indexOf("{summary === null ? (");
    expect(branchIdx).toBeGreaterThan(-1);
    const spinnerBlock = SRC.slice(branchIdx, SRC.indexOf(") : (", branchIdx));
    expect(spinnerBlock).toMatch(/Loader2/);
    expect(spinnerBlock).toMatch(/tc\("loading"\)/);
  });

  it("fetches the impact summary only while the dialog is open, and ignores a stale response after close/unmount", () => {
    expect(SRC).toMatch(/if \(!open\) return;/);
    expect(SRC).toMatch(/let cancelled = false;/);
    expect(SRC).toMatch(/if \(!cancelled\) setSummary\(data\);/);
    expect(SRC).toMatch(/return \(\) => \{\s*cancelled = true;\s*\};/);
  });
});

describe("DeleteTournamentDialog — dialog close resets all confirm state (no stale typed/summary on reopen)", () => {
  it("clears summary, typed, and hasDownloaded when the dialog closes", () => {
    const fnStart = SRC.indexOf("function handleOpenChange(next: boolean) {");
    const body = SRC.slice(fnStart, SRC.indexOf("\n  }", fnStart) + 4);
    expect(body).toMatch(/setSummary\(null\);/);
    expect(body).toMatch(/setTyped\(""\);/);
    expect(body).toMatch(/setHasDownloaded\(false\);/);
  });
});

describe("DeleteTournamentDialog — delete request", () => {
  const fnStart = SRC.indexOf("async function handleDelete() {");
  const body = SRC.slice(fnStart, SRC.indexOf("\n  }", fnStart) + 4);

  it("bails out with no request if summary hasn't loaded (defense-in-depth alongside the disabled button)", () => {
    expect(body).toMatch(/if \(!summary\) return;/);
  });

  it("sends confirmSlug as a URL-encoded query param matching the fetched publicSlug", () => {
    expect(body).toMatch(
      /confirmSlug=\$\{encodeURIComponent\(summary\.publicSlug\)\}/,
    );
    // apiFetch call (docs/plans/client-api-fetch-sweep-guide.md): the DELETE
    // method is an option next to parse/errorBody.
    expect(body).toMatch(/apiFetch\(\s*`\/api\/tournaments\/\$\{tournamentId\}\?confirmSlug=/);
    expect(body).toMatch(/\{ method: "DELETE", parse: "none", errorBody: "lenient" \}/);
  });

  it("only navigates away on success; shows a translated error toast (with fallback) on failure", () => {
    expect(body).toMatch(/if \(!res\.ok\) \{/);
    expect(body).toMatch(/toast\.error\(res\.error \|\| t\("deleteFailed"\)\);/);
    expect(body).toMatch(/router\.push\("\/tournaments"\);/);
  });
});

describe("DeleteTournamentDialog — backup download filename sanitization", () => {
  it("strips non-alphanumeric characters from the tournament name before using it as a filename", () => {
    expect(SRC).toMatch(
      /link\.download = `\$\{tournamentName\.replace\(\/\[\^a-zA-Z0-9\]\/g, "_"\)\}_backup\.json`;/,
    );
  });
});
