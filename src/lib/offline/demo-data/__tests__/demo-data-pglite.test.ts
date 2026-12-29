/**
 * The demo data of the offline binary (docs/plans/offline-single-binary.md,
 * Phase 2c) on a real Prisma client over PGlite — the offline profile's own
 * client, one session, every migration applied, in a throwaway data
 * directory:
 * - the one seed loads in the profile's options (owner = the local owner, no
 *   seed accounts), without a QueryInsideTransactionError, every one of the
 *   seven tournament types among its tournaments; duration logged;
 * - for every seeded tournament the standings route and the round route of
 *   every round answer 200 (the arbiter's views read what the seed wrote);
 * - no row carries the known seed password;
 * - a second load is refused; of two concurrent claims exactly one wins;
 * - removal: a demo tournament the user changed is named and needs the
 *   confirmation; afterwards the row count of every table (Prisma's model
 *   list) equals the count before the load; a user-made tournament survives,
 *   one attached to the demo event survives detached; stored images go.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-demo-data-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const session = { current: null as null | { user: { id: string; role: string; email: string; name: string } } };
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));

const { db } = await import("@/lib/db");
const service = await import("../service");
const { claimDemoDataLoad, readDemoDataRecord, isDemoData, deleteDemoDataRecord } = await import("../store");
const { countEveryTable } = await import("./table-counts");
const { offlineImageDir } = await import("@/lib/offline/paths");

/** The files under the offline image directory (the storage layer's filesystem mode). */
function storedImageFiles(): string[] {
  const root = offlineImageDir()!;
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name));
}
const { TOURNAMENT_TYPES } = await import("@/lib/tournament-types");
const standingsRoute = await import("@/app/api/tournaments/[id]/standings/route");
const roundRoute = await import("@/app/api/tournaments/[id]/rounds/[roundNumber]/route");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

async function runToEnd(start: (whenDone: (p: Promise<void>) => void) => Promise<unknown>) {
  let done: Promise<void> | undefined;
  const outcome = await start((p) => {
    done = p;
  });
  if (done) await done;
  return outcome;
}

let ownerId = "";
let userTournamentId = "";
let userAttachedTournamentId = "";
let before: Record<string, number> = {};

describe("demo data on PGlite", () => {
  it("loads the one seed for the local owner, every tournament type, no seed account", async () => {
    const owner = await db.user.create({
      data: { email: "owner@offline.local", name: "Owner", role: "ADMIN", isSystemAdmin: true },
    });
    ownerId = owner.id;
    session.current = { user: { id: owner.id, role: "ADMIN", email: owner.email, name: owner.name } };
    userTournamentId = (
      await db.tournament.create({ data: { name: "My own open", publicSlug: "my-own-open", type: "SWISS", rounds: 5, createdById: ownerId } })
    ).id;
    before = await countEveryTable(db);
    expect(storedImageFiles()).toEqual([]);

    const t0 = Date.now();
    // The app's own requests share the one PGlite session with the seed: a
    // probe query every 50 ms measures the longest wait one of them sees.
    let probing = true;
    let longestWaitMs = 0;
    const probe = (async () => {
      while (probing) {
        const p0 = Date.now();
        await db.user.count();
        longestWaitMs = Math.max(longestWaitMs, Date.now() - p0);
        await new Promise((r) => setTimeout(r, 50));
      }
    })();
    const outcome = await runToEnd((w) => service.startDemoDataLoad(ownerId, w));
    probing = false;
    await probe;
    const seconds = (Date.now() - t0) / 1000;
    console.log(`[demo-data test] load on PGlite: ${seconds.toFixed(1)} s, longest wait of a concurrent query ${longestWaitMs} ms`);
    // The page's progress polls and the app's other requests are served during the load.
    expect(longestWaitMs).toBeLessThan(5_000);
    expect(outcome).toEqual({ started: true });

    const status = await service.demoDataStatus();
    expect(status.error).toBeUndefined();
    const loadedCounts = await countEveryTable(db);
    const created = Object.keys(loadedCounts).reduce((n, m) => n + loadedCounts[m] - before[m], 0);
    console.log(`[demo-data test] rows created: ${created}`);
    expect(status.state).toBe("loaded");
    const record = (await readDemoDataRecord())!;
    expect(record.state).toBe("loaded");
    expect(record.rows.tournament.length).toBe(status.tournamentCount);
    expect(Object.keys(record.digests ?? {}).sort()).toEqual([...record.rows.tournament].sort());

    // Every tournament the seed made is recorded (and only those, plus nothing of the user's).
    const all = await db.tournament.findMany({ select: { id: true, type: true, createdById: true, name: true } });
    const seeded = all.filter((t) => t.id !== userTournamentId);
    expect(seeded.map((t) => t.id).sort()).toEqual([...record.rows.tournament].sort());
    expect(new Set(seeded.map((t) => t.type))).toEqual(new Set(TOURNAMENT_TYPES));
    expect(seeded.every((t) => t.name.startsWith("DEMO "))).toBe(true);
    expect(seeded.every((t) => t.createdById === ownerId)).toBe(true);
    expect(record.rows.event).toHaveLength(1);
    expect(record.rows.ratingList.length).toBeGreaterThan(0);
    // The showcase's images went through the storage layer into the data directory.
    expect(storedImageFiles().length).toBeGreaterThan(0);

    // No seed account: one admin (the owner), nothing signs in with the seed password.
    const users = await db.user.findMany({ select: { id: true, role: true, passwordHash: true } });
    expect(users.filter((u) => u.role === "ADMIN" || u.role === "SUPER_ADMIN").map((u) => u.id)).toEqual([ownerId]);
    for (const u of users) {
      if (u.passwordHash) expect(await bcrypt.compare("admin123", u.passwordHash)).toBe(false);
    }
  }, 300_000);

  it("every seeded tournament's standings and rounds read back through the routes", async () => {
    const record = (await readDemoDataRecord())!;
    const failures: string[] = [];
    for (const id of record.rows.tournament) {
      const params = Promise.resolve({ id });
      const res = await standingsRoute.GET(new Request(`http://localhost/api/tournaments/${id}/standings`), {
        params,
      });
      if (res.status !== 200) failures.push(`standings ${id}: ${res.status} ${await res.text()}`);
      const rounds = await db.round.findMany({ where: { tournamentId: id }, select: { roundNumber: true } });
      for (const { roundNumber } of rounds) {
        const r = await roundRoute.GET(
          new Request(`http://localhost/api/tournaments/${id}/rounds/${roundNumber}`),
          { params: Promise.resolve({ id, roundNumber: String(roundNumber) }) },
        );
        if (r.status !== 200) failures.push(`round ${id}/${roundNumber}: ${r.status} ${await r.text()}`);
      }
    }
    expect(failures).toEqual([]);
  }, 300_000);

  it("refuses a second load; of two concurrent claims exactly one wins", async () => {
    await expect(service.startDemoDataLoad(ownerId)).resolves.toEqual({ started: false, reason: "exists" });

    const saved = (await db.appSetting.findUnique({ where: { key: "offline.demoData" } }))!;
    await deleteDemoDataRecord();
    const claims = await Promise.all([claimDemoDataLoad(new Date()), claimDemoDataLoad(new Date())]);
    expect(claims.filter((c) => c !== null)).toHaveLength(1);
    await db.appSetting.update({ where: { key: "offline.demoData" }, data: { value: saved.value } });
  }, 60_000);

  it("marks demo tournaments and the demo event, not the user's", async () => {
    const record = (await readDemoDataRecord())!;
    await expect(isDemoData({ tournamentId: record.rows.tournament[0] })).resolves.toBe(true);
    await expect(isDemoData({ eventId: record.rows.event[0] })).resolves.toBe(true);
    await expect(isDemoData({ tournamentId: userTournamentId })).resolves.toBe(false);
  });

  it("names a demo tournament the user changed, removes it only when confirmed; leaves the user's data", async () => {
    const record = (await readDemoDataRecord())!;
    const edited = record.rows.tournament[3];
    await db.tournament.update({ where: { id: edited }, data: { location: "Changed by the user" } });
    // A tournament of the user's own, attached to the demo event.
    userAttachedTournamentId = (
      await db.tournament.create({
        data: { name: "My club cup", publicSlug: "my-club-cup", type: "ROUND_ROBIN", rounds: 3, createdById: ownerId, eventId: record.rows.event[0] },
      })
    ).id;

    const refused = await service.startDemoDataRemoval({ confirmChanged: false });
    expect(refused).toMatchObject({ started: false, reason: "changed" });
    if (!refused.started && refused.reason === "changed") {
      expect(refused.tournaments.map((t) => t.id)).toEqual([edited]);
    }
    expect((await service.demoDataStatus()).state).toBe("loaded");

    const t0 = Date.now();
    await expect(runToEnd((w) => service.startDemoDataRemoval({ confirmChanged: true }, w))).resolves.toEqual({
      started: true,
    });
    console.log(`[demo-data test] removal on PGlite: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    expect(await service.demoDataStatus()).toMatchObject({ state: "none" });
    await expect(readDemoDataRecord()).resolves.toBeNull();

    const own = await db.tournament.findMany({ select: { id: true, eventId: true }, orderBy: { name: "asc" } });
    expect(own).toEqual([
      { id: userAttachedTournamentId, eventId: null },
      { id: userTournamentId, eventId: null },
    ]);
    const after = await countEveryTable(db);
    expect(after).toEqual({ ...before, Tournament: before.Tournament + 1 });
    // The demo tournaments' stored images went with them.
    expect(storedImageFiles()).toEqual([]);
  }, 300_000);

  it("loads again after a removal", async () => {
    await db.tournament.delete({ where: { id: userAttachedTournamentId } });
    const outcome = await runToEnd((w) => service.startDemoDataLoad(ownerId, w));
    expect(outcome).toEqual({ started: true });
    expect((await service.demoDataStatus()).state).toBe("loaded");
    await runToEnd((w) => service.startDemoDataRemoval({ confirmChanged: false }, w));
    expect(await countEveryTable(db)).toEqual(before);
  }, 300_000);
});
