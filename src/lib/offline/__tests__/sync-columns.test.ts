/**
 * The sync's column and model tables against Prisma
 * (docs/plans/offline-single-binary.md, Phase 3a): a new Tournament column or
 * a new model below a tournament fails here until it is decided in
 * ../sync-columns.ts.
 */
import { describe, expect, test } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { BACKUP_MODELS, TOURNAMENT_BACKUP_FIELDS } from "@/lib/backup-fields";
import { TOURNAMENT_CLONEABLE_FIELDS, TOURNAMENT_NON_CLONEABLE_FIELDS } from "@/lib/tournament-cloneable-fields";
import { PUSHED_TOURNAMENT_COLUMNS, SYNC_MODELS, TOURNAMENT_PUSH_FIELDS } from "../sync-columns";
import { SYNC_ROW_MODELS } from "../sync-payload";

const tournamentColumns = Object.keys(Prisma.TournamentScalarFieldEnum).sort();
const SYNC_COLUMNS = [
  "checkedOutAt", "checkedOutById", "checkedOutDevice", "syncRevision", "lastPushAt", "syncState",
  "remoteId", "remoteBaseUrl", "remoteRevision",
];

describe("TOURNAMENT_PUSH_FIELDS", () => {
  test("decides every Tournament column that is not a setting (settings always travel)", () => {
    expect(Object.keys(TOURNAMENT_PUSH_FIELDS).sort()).toEqual(Object.keys(TOURNAMENT_NON_CLONEABLE_FIELDS).sort());
    expect([...TOURNAMENT_CLONEABLE_FIELDS, ...Object.keys(TOURNAMENT_PUSH_FIELDS)].sort()).toEqual(tournamentColumns);
  });

  test("ownership, event, slug, secrets and the sync state are the server's", () => {
    for (const f of ["createdById", "eventId", "publicSlug", "registrationToken", "testCopyOfId", ...SYNC_COLUMNS]) {
      expect(TOURNAMENT_PUSH_FIELDS[f].kind, f).toBe("server");
    }
    expect(TOURNAMENT_PUSH_FIELDS.isTestCopy.kind).toBe("identity");
    expect(TOURNAMENT_PUSH_FIELDS.completedAt.kind).toBe("derived");
    expect(TOURNAMENT_PUSH_FIELDS.name.kind).toBe("payload");
  });

  test("every policy but payload says why", () => {
    for (const [f, p] of Object.entries(TOURNAMENT_PUSH_FIELDS)) {
      if (p.kind !== "payload") expect(p.why.length, f).toBeGreaterThan(10);
    }
  });

  test("the sync columns are never carried by a backup (nor a copy: not cloneable)", () => {
    for (const f of SYNC_COLUMNS) {
      expect(TOURNAMENT_BACKUP_FIELDS[f]?.kind, f).toBe("target");
      expect(TOURNAMENT_CLONEABLE_FIELDS as readonly string[], f).not.toContain(f);
    }
  });

  test("the pushed columns are exactly the six of the sync section", () => {
    expect([...PUSHED_TOURNAMENT_COLUMNS].sort()).toEqual(
      ["fideEventCode", "fideMode", "fideModeRevokedAt", "isInviteOnly", "registrationDeadline", "registrationOpen"].sort(),
    );
  });
});

describe("SYNC_MODELS", () => {
  test("classifies every model below a tournament (BACKUP_MODELS, itself pinned against the schema)", () => {
    expect(Object.keys(SYNC_MODELS).sort()).toEqual(Object.keys(BACKUP_MODELS).sort());
  });

  test("carried ⇔ the backup carries it", () => {
    for (const [model, entry] of Object.entries(BACKUP_MODELS)) {
      expect(SYNC_MODELS[model].kind === "carried", model).toBe(!("notCarried" in entry));
    }
  });

  test("every kept / server-only model says why", () => {
    for (const [model, p] of Object.entries(SYNC_MODELS)) {
      if (p.kind !== "carried") expect(p.why.length, model).toBeGreaterThan(10);
    }
  });

  test("the payload's id-carrying sections are the carried models' delegates", () => {
    const carried = Object.entries(SYNC_MODELS)
      .filter(([m, p]) => p.kind === "carried" && m !== "Tournament")
      .map(([m]) => m[0].toLowerCase() + m.slice(1))
      .sort();
    expect([...SYNC_ROW_MODELS].sort()).toEqual(carried);
  });
});
