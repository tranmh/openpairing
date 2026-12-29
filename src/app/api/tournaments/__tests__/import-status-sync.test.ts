/// <reference types="vitest/globals" />
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Bug 3 — an imported tournament whose rounds are all COMPLETED used to linger
 * on status IN_PROGRESS ("Laufend") because the import handlers never
 * reconciled the status against the rounds. Every import path must reconcile
 * status after creating the tournament + rounds.
 *
 * The TRF file route, the TRF-URL route and the SWI-XML / SwissChess .SWT
 * file routes all delegate persistence to the shared sink `src/lib/ingest/persist.ts` (`persistTrfImportInput`), which is
 * where the reconciliation now lives. The backup import route still persists
 * inline, so it keeps its own call.
 */
const INLINE_ROUTES = {
  "backup import": join(__dirname, "../../tournaments/import/route.ts"),
};

// Routes that reconcile via the shared ingest sink instead of inline.
const SINK_DELEGATING_ROUTES = {
  "TRF file import": join(__dirname, "../../tournaments/trf-import/route.ts"),
  "TRF URL import": join(__dirname, "../../tournaments/import-url/route.ts"),
  "SWI-XML file import": join(__dirname, "../../tournaments/swi-import/route.ts"),
  "SwissChess .SWT file import": join(__dirname, "../../tournaments/swt-import/route.ts"),
};

const SINK = join(__dirname, "../../../../lib/ingest/persist.ts");
// The team sink (`persistTeamImportInput`) of the SwissChess .SWT team files.
const TEAM_SINK = join(__dirname, "../../../../lib/ingest/persist-team.ts");

describe("import handlers reconcile tournament status", () => {
  for (const [label, file] of Object.entries(INLINE_ROUTES)) {
    it(`${label} imports syncTournamentStatus`, () => {
      const src = readFileSync(file, "utf-8");
      expect(src).toMatch(
        /import \{ syncTournamentStatus \} from "@\/lib\/tournament-status"/,
      );
    });

    it(`${label} calls syncTournamentStatus after creation`, () => {
      const src = readFileSync(file, "utf-8");
      expect(src).toMatch(/await syncTournamentStatus\(/);
    });
  }

  it("the shared ingest sink imports and calls syncTournamentStatus", () => {
    const src = readFileSync(SINK, "utf-8");
    expect(src).toMatch(
      /import \{ syncTournamentStatus \} from "@\/lib\/tournament-status"/,
    );
    expect(src).toMatch(/await syncTournamentStatus\(/);
  });

  it("the team ingest sink imports and calls syncTournamentStatus", () => {
    const src = readFileSync(TEAM_SINK, "utf-8");
    expect(src).toMatch(
      /import \{ syncTournamentStatus \} from "@\/lib\/tournament-status"/,
    );
    expect(src).toMatch(/await syncTournamentStatus\(/);
  });

  it("the SwissChess .SWT route sends team files to the team sink", () => {
    const src = readFileSync(SINK_DELEGATING_ROUTES["SwissChess .SWT file import"], "utf-8");
    expect(src).toMatch(/persistTeamImportInput/);
  });

  for (const [label, file] of Object.entries(SINK_DELEGATING_ROUTES)) {
    it(`${label} delegates persistence to the shared sink`, () => {
      const src = readFileSync(file, "utf-8");
      expect(src).toMatch(/persistTrfImportInput/);
    });
  }
});
