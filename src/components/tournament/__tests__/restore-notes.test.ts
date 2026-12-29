/**
 * The restore notes as the restore UIs list them (team leagues, Phase 5 review
 * m21): every lost official, revoked invitation and reset report is a line in
 * the user's language; a restore without notes shows nothing.
 */
import { createTranslator } from "use-intl/core";
import en from "../../../../messages/en.json";
import sr from "../../../../messages/sr.json";
import { restoreNotesLines } from "../restore-notes";
import { hasRestoreNotes, NO_RESTORE_NOTES, type RestoreNotes } from "@/lib/restore-notes";

const notes: RestoreNotes = {
  officials: { relinked: 2, lost: [{ user: "Anna", role: "DEPUTY", team: "SK Example II", reason: "missing" }] },
  invites: { repointed: 1, revoked: [{ email: "b•••@example.org", team: "SK Example II", reason: "ambiguous" }] },
  reports: { reset: 2, disputesReopened: 1 },
};

describe("restoreNotesLines", () => {
  test("one line per lost official and revoked invitation, then the report counts", () => {
    const t = createTranslator({ locale: "en", messages: en, namespace: "restoreNotes" });
    expect(restoreNotesLines(notes, t as never)).toEqual([
      "Anna (Deputy) is no longer an official of SK Example II: the backup holds no team of that name. Invite them again.",
      "The invitation to b•••@example.org for SK Example II was revoked: the backup holds more than one team of that name.",
      "Match reports set back to open (the restored boards do not bear them out): 2",
      "Disputed match reports set back to entered (a backup does not carry the disputes; the other team can answer again): 1",
    ]);
  });

  test("every locale bundle that has the keys renders them (Serbian in the file's Cyrillic script)", () => {
    const t = createTranslator({ locale: "sr", messages: sr, namespace: "restoreNotes" });
    const lines = restoreNotesLines(notes, t as never);
    expect(lines).toHaveLength(4);
    expect(lines.join(" ")).toMatch(/[\u0400-\u04FF]/);
    expect(lines[0]).toContain("Anna");
  });

  test("a restore that gave everything back has no notes", () => {
    expect(hasRestoreNotes(NO_RESTORE_NOTES)).toBe(false);
    expect(hasRestoreNotes({ ...NO_RESTORE_NOTES, officials: { relinked: 3, lost: [] }, invites: { repointed: 2, revoked: [] } })).toBe(false);
    expect(hasRestoreNotes(notes)).toBe(true);
  });
});
