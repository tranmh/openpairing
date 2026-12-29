import { describe, expect, it } from "vitest";
import en from "../../../../messages/en.json";
import de from "../../../../messages/de.json";
import { BLOCKS } from "@/lib/blocks/definitions";
import { blockPayload } from "@/lib/blocks/response";
import { EntryClosed, assertEntryOpen, entryCompletedBlock, isEntryClosed, moveDestCompletedBlock } from "../completed";

/**
 * F-A2: adding a participant (player, team, registration approval, bulk
 * import) to a COMPLETED tournament is an explained class-ii block — a new
 * entry would change its final standings after the fact; the way out is to
 * reopen the tournament first. The move answers its own MOVE_DEST_COMPLETED.
 */
describe("entry into a completed tournament", () => {
  it("is refused only for COMPLETED", () => {
    expect(isEntryClosed("COMPLETED")).toBe(true);
    for (const s of ["SETUP", "REGISTRATION", "IN_PROGRESS"]) expect(isEntryClosed(s)).toBe(false);
  });

  it("is class ii with the reopen way out", () => {
    const def = BLOCKS.ENTRY_TOURNAMENT_COMPLETED;
    expect(def.overridable).toBe(false);
    expect(def.workarounds).toEqual(["reopenTournamentToAdd", "copyTournament"]);
  });

  it("names the tournament; its way out links to the overview, whose Reopen button reopens it", () => {
    const instance = entryCompletedBlock({ id: "t1", name: "Open A" });
    const payload = blockPayload(instance, (_ns, key, params) => `${key} ${JSON.stringify(params)}`, "t1");
    expect(payload.code).toBe("ENTRY_TOURNAMENT_COMPLETED");
    expect(payload.reason).toBe('reason.ENTRY_TOURNAMENT_COMPLETED {"tournament":"Open A"}');
    expect(payload.workarounds).toEqual([
      expect.objectContaining({ id: "reopenTournamentToAdd", kind: "link", href: "/tournaments/t1" }),
    ]);
  });

  it("has its texts in de and en", () => {
    for (const bundle of [en, de] as unknown as Record<string, Record<string, Record<string, string>>>[]) {
      expect(bundle.blocks.reason.ENTRY_TOURNAMENT_COMPLETED).toContain("{tournament}");
      expect(bundle.blocks.workaround.reopenTournamentToAdd).toBeTruthy();
    }
  });

  it("assertEntryOpen throws EntryClosed for the row read under the lock", () => {
    expect(() => assertEntryOpen("t1", { status: "COMPLETED", name: "Open A" })).toThrow(EntryClosed);
    expect(() => assertEntryOpen("t1", { status: "IN_PROGRESS", name: "Open A" })).not.toThrow();
    expect(() => assertEntryOpen("t1", null)).not.toThrow();
  });

  it("a knockout (no Reopen: its bracket decides) offers a copy instead", () => {
    for (const type of ["KNOCKOUT", "KNOCKOUT_TEAM"]) {
      const payload = blockPayload(entryCompletedBlock({ id: "t1", name: "KO", type }), (_ns, key) => key, "t1");
      expect(payload.workarounds.map((w) => w.id)).toEqual(["copyTournament"]);
    }
    for (const type of ["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"]) {
      const payload = blockPayload(entryCompletedBlock({ id: "t1", name: "X", type }), (_ns, key) => key, "t1");
      expect(payload.workarounds.map((w) => w.id)).toEqual(["reopenTournamentToAdd"]);
    }
  });
});

/**
 * F-B8: a move into a finished tournament (MOVE_DEST_COMPLETED) pointed at
 * "Reopen" on the target's overview for every type, but a knockout's overview
 * has no Reopen (TournamentStatusControl is hidden: the bracket decides the
 * end). Every way out must exist for the target's type, and link to the
 * TARGET (the block is answered on the source's route).
 */
describe("a move into a completed tournament (F-B8)", () => {
  const translate = (_ns: string, key: string) => key;

  it("offers Reopen on the target's overview for every type that has one", () => {
    for (const type of ["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"]) {
      const payload = blockPayload(moveDestCompletedBlock({ id: "dest", name: "B", type }), translate, "source");
      expect(payload.code).toBe("MOVE_DEST_COMPLETED");
      expect(payload.workarounds, type).toEqual([
        expect.objectContaining({ id: "reopenTournament", kind: "link", href: "/tournaments/dest" }),
      ]);
    }
  });

  it("a knockout target (no Reopen) offers a copy of the target instead", () => {
    for (const type of ["KNOCKOUT", "KNOCKOUT_TEAM"]) {
      const payload = blockPayload(moveDestCompletedBlock({ id: "dest", name: "KO", type }), translate, "source");
      expect(payload.workarounds, type).toEqual([
        expect.objectContaining({ id: "copyTournament", kind: "link", href: "/tournaments/dest" }),
      ]);
    }
  });

  it("the definition lists both ways out", () => {
    expect(BLOCKS.MOVE_DEST_COMPLETED.workarounds).toEqual(["reopenTournament", "copyTournament"]);
  });
});
