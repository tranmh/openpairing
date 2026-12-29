/**
 * F-B10: every place an add is offered explains a finished tournament
 * (ENTRY_TOURNAMENT_COMPLETED) before the arbiter acts — the add-player and
 * add-team sheets (late-entry-client.test.tsx, late-entry-team-form.test.ts),
 * the CSV import dialog and the registration approval buttons (players and
 * teams) — and an approval refused with the block opens the
 * BlockedActionDialog with its way out instead of a bare toast. Source pins:
 * the dialogs are portals and the tables need a router (nothing renders
 * statically).
 */
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (f: string) => readFileSync(join(__dirname, "..", f), "utf-8");

describe("the finished-tournament notice where an add is offered", () => {
  test("the CSV import dialog shows it while open", () => {
    expect(read("player-import-dialog.tsx")).toMatch(/<EntryClosedNotice tournamentId=\{tournamentId\} entity="player" enabled=\{open\}/);
  });

  test("the registration tables show it while a registration is pending", () => {
    expect(read("registration-table.tsx")).toMatch(/<EntryClosedNotice tournamentId=\{tournamentId\} entity="player" enabled=\{counts\.PENDING > 0\}/);
    expect(read("team-registration-table.tsx")).toMatch(/<EntryClosedNotice tournamentId=\{tournamentId\} entity="team" enabled=\{pending > 0\}/);
    expect(read("team-registration-table.tsx")).toMatch(/const pending = teamRegistrations\.filter\(\(r\) => r\.status === "PENDING"\)\.length/);
  });

  test("an approval refused with a block opens the BlockedActionDialog", () => {
    for (const f of ["registration-table.tsx", "team-registration-table.tsx"]) {
      const src = read(f);
      expect(src, f).toMatch(/blocked\.run\(/);
      expect(src, f).toContain("<BlockedActionDialog");
    }
  });

  test("EntryClosedNotice loads the late entry and renders only the ENTRY_TOURNAMENT_COMPLETED notice", () => {
    const src = read("late-entry-section.tsx");
    expect(src).toMatch(/export function EntryClosedNotice/);
    expect(src).toMatch(/useLateEntry\(tournamentId, entity, enabled\)/);
    expect(src).toMatch(/entryClosedNotice\(/);
  });
});
