/**
 * Late entry of a team (docs/plans/arbiter-flexibility.md, Phase 4): the
 * add-team sheet (team-form.tsx) loads GET …/late-entry?entity=team after
 * the start and shows the missed-rounds section (zero points / bye) for a
 * Swiss team or the not-paired notice for RR_TEAM / KNOCKOUT_TEAM, sends the
 * missed rounds with both save buttons, and shows the notice an add
 * answered; the edit sheet edits the team's missed rounds. The section, the
 * requests and the decisions are covered in late-entry-client.test.tsx; this
 * pins the wiring (the sheet is a portal: nothing renders statically).
 */
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const form = readFileSync(join(__dirname, "..", "team-form.tsx"), "utf-8");
const table = readFileSync(join(__dirname, "..", "team-table.tsx"), "utf-8");

describe("add-team sheet: late entry", () => {
  test("the team table tells the sheet whether a round was played", () => {
    expect(table).toMatch(/<TeamForm[\s\S]*?hasRounds=\{hasRounds\}[\s\S]*?\/>/);
    expect(form).toMatch(/hasRounds\?: boolean;/);
  });

  test("adding loads the team's late entry (a finished tournament without rounds explains too, F-B10); editing loads the team's missed rounds", () => {
    expect(form).toMatch(/useLateEntry\(tournamentId, "team", open && !isEdit\)/);
    expect(form).toMatch(/\{!isEdit && \(\s*<LateEntrySection/);
    expect(form).toMatch(/useMissedRoundsEditor\(\s*tournamentId,\s*"team",\s*editingTeam\?\.id \?\? null,\s*open && isEdit && hasRounds/);
  });

  test("the add sends the missed rounds (both buttons go through saveTeam)", () => {
    expect(form).toMatch(/createTeam\(tournamentId, data, lateEntry\.body\(\)\)/);
    expect(form).toMatch(/handleSubmit\(onSubmitAndAddAnother\)/);
    expect(form).toMatch(/handleSubmit\(onSubmitAndClose\)/);
  });

  test("the section is rendered for a team, the notice an add answered opens the notice dialog", () => {
    expect(form).toMatch(/<LateEntrySection[\s\S]*?entity="team"/);
    expect(form).toMatch(/<MissedRoundsEditor[\s\S]*?entity="team"/);
    expect(form).toContain("<LateEntryNoticeDialog notice={addedNotice}");
    expect(form).toContain("<BlockedActionDialog");
  });

  test("the edit keeps its PATCH (no late entry on an edit)", () => {
    expect(form).toMatch(/`\/api\/tournaments\/\$\{tournamentId\}\/teams\/\$\{editingTeam!\.id\}`/);
    expect(form).toContain('method: "PATCH"');
  });
});
