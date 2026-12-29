/**
 * Both restore routes on real Postgres (final review finding 16):
 *
 * - a test copy's backup is refused over a real tournament (409
 *   RESTORE_TEST_COPY_OVER_REAL), uploaded or stored, and nothing changes —
 *   no row replaced, no backup written;
 * - every restore stores the state it replaces first (BEFORE_RESTORE), even
 *   with the tournament's auto-backups switched off, and restoring that
 *   snapshot undoes the restore.
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set (a
 * throwaway database).
 */
import "dotenv/config";
import { describe, test, expect, vi, beforeAll, afterAll } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: fixtureUser.id } } })),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));

import { db } from "@/lib/db";
import { buildBackupJson } from "@/lib/backup";
import { POST as restoreUploadRoute } from "../route";
import { POST as restoreStoredRoute } from "../../backups/[backupId]/route";
import {
  addPlayers,
  cleanupFixtures,
  createTournament,
  type FixtureContext,
} from "@/app/api/tournaments/[id]/rounds/__tests__/helpers/generation-fixtures";

const fixtureUser = { id: "" };
const haveDb = Boolean(process.env.DATABASE_URL);
vi.setConfig({ testTimeout: 60_000 });
const f: FixtureContext = { db, userId: "", run: `zz-restore-${Date.now()}`, tournamentIds: [] };

type Res = { status: number; body: Record<string, unknown> };

const restoreUpload = (id: string, backup: unknown) =>
  restoreUploadRoute(
    new Request(`http://localhost/api/tournaments/${id}/restore`, { method: "POST", body: JSON.stringify(backup) }),
    { params: Promise.resolve({ id }) },
  ) as unknown as Promise<Res>;
const restoreStored = (id: string, backupId: string) =>
  restoreStoredRoute(new Request(`http://localhost/api/tournaments/${id}/backups/${backupId}`, { method: "POST" }), {
    params: Promise.resolve({ id, backupId }),
  }) as unknown as Promise<Res>;

const playerNames = async (tournamentId: string) =>
  (await db.player.findMany({ where: { tournamentId }, orderBy: { startingRank: "asc" } })).map((p) => p.name);
const backupTriggers = async (tournamentId: string) =>
  (await db.tournamentBackup.findMany({ where: { tournamentId }, orderBy: { createdAt: "asc" } })).map((b) => b.trigger);

describe.skipIf(!haveDb)("restore (real Postgres)", () => {
  beforeAll(async () => {
    const user = await db.user.create({ data: { email: `${f.run}@example.invalid`, name: f.run } });
    fixtureUser.id = user.id;
    f.userId = user.id;
  });

  afterAll(async () => {
    await cleanupFixtures(f);
    if (fixtureUser.id) await db.user.delete({ where: { id: fixtureUser.id } });
    await db.$disconnect();
  });

  test("a test copy's backup over a real tournament: refused on both routes, nothing written", async () => {
    const real = await createTournament(f, "SWISS", { autoBackup: false });
    await addPlayers(f, real.id, 4);
    const testCopy = await createTournament(f, "SWISS", { isTestCopy: true, testCopyOfId: real.id, visibility: "DRAFT" });
    await addPlayers(f, testCopy.id, 6);
    const copyBackup = await buildBackupJson(testCopy.id);
    expect(copyBackup?.tournament).toMatchObject({ isTestCopy: true });
    const stored = await db.tournamentBackup.create({
      data: { tournamentId: real.id, trigger: "MANUAL", data: JSON.parse(JSON.stringify(copyBackup)) },
    });
    const before = await playerNames(real.id);

    const viaUpload = await restoreUpload(real.id, { ...copyBackup, acknowledge: ["RESTORE_TEST_COPY_OVER_REAL"] });
    expect(viaUpload.status).toBe(409);
    expect(viaUpload.body.code).toBe("RESTORE_TEST_COPY_OVER_REAL");
    const viaStored = await restoreStored(real.id, stored.id);
    expect(viaStored.status).toBe(409);
    expect(viaStored.body.code).toBe("RESTORE_TEST_COPY_OVER_REAL");

    expect(await playerNames(real.id)).toEqual(before);
    expect(await backupTriggers(real.id)).toEqual(["MANUAL"]);
    expect(await db.tournament.findUniqueOrThrow({ where: { id: real.id } })).toMatchObject({ isTestCopy: false });
  });

  test("a restore stores the replaced state first (auto-backups off) and can be undone", async () => {
    const t = await createTournament(f, "SWISS", { autoBackup: false });
    await addPlayers(f, t.id, 4);
    const fourPlayers = await buildBackupJson(t.id);
    await db.player.create({ data: { tournamentId: t.id, name: "Late", startingRank: 5 } });
    expect(await playerNames(t.id)).toEqual(["P1", "P2", "P3", "P4", "Late"]);

    // Uploaded file: back to four players; the five-player state is kept.
    const restored = await restoreUpload(t.id, JSON.parse(JSON.stringify(fourPlayers)));
    expect(restored.status, JSON.stringify(restored.body)).toBe(200);
    expect(await playerNames(t.id)).toEqual(["P1", "P2", "P3", "P4"]);
    const [snapshot] = await db.tournamentBackup.findMany({ where: { tournamentId: t.id, trigger: "BEFORE_RESTORE" } });
    expect(snapshot).toBeDefined();

    // Undo through the stored-backup route — which snapshots the four-player state in turn.
    const undone = await restoreStored(t.id, snapshot.id);
    expect(undone.status, JSON.stringify(undone.body)).toBe(200);
    expect(await playerNames(t.id)).toEqual(["P1", "P2", "P3", "P4", "Late"]);
    expect(await backupTriggers(t.id)).toEqual(["BEFORE_RESTORE", "BEFORE_RESTORE"]);
  });
});
