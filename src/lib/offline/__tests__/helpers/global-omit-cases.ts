/**
 * Finding 51 (docs/plans/offline-single-binary.md): the cases both real
 * clients of `src/lib/db.ts` must pass — the offline profile's PGlite client
 * (`global-omit.test.ts`) and the hosted `PrismaPg` client on PostgreSQL
 * (`global-omit.integration.test.ts`). The sync columns are absent from every
 * result unless a query asks for them; writes still accept them.
 */
import { expect, test } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { SYNC_COLUMN_NAMES } from "../../sync-columns";

type Row = Record<string, unknown>;

function expectNoSyncColumns(row: unknown, what: string): void {
  expect(row, what).toBeTruthy();
  for (const col of SYNC_COLUMN_NAMES) expect(Object.keys(row as Row), `${what}: ${col}`).not.toContain(col);
}

export function defineGlobalOmitCases(getDb: () => PrismaClient, prefix: string): void {
  let seq = 0;
  async function seed() {
    const db = getDb();
    seq += 1;
    const userId = `${prefix}-u`;
    await db.user.upsert({ where: { id: userId }, update: {}, create: { id: userId, email: `${prefix}@omit.test`, name: "Omit" } });
    const event = await db.event.create({
      data: { name: `E${seq}`, publicSlug: `${prefix}-e-${seq}`, createdById: userId, checkedOutDevice: "written" },
    });
    // A write of the sync columns is accepted (create input), the result omits them.
    const tournament = await db.tournament.create({
      data: {
        name: `T${seq}`, publicSlug: `${prefix}-t-${seq}`, createdById: userId, type: "SWISS", rounds: 3,
        eventId: event.id, checkedOutAt: new Date(), checkedOutById: userId, checkedOutDevice: "laptop", syncRevision: 4,
        syncState: "{}", lastPushAt: new Date(), remoteId: "r", remoteBaseUrl: "https://x", remoteRevision: 2,
      },
    });
    await db.player.create({ data: { tournamentId: tournament.id, name: "P", startingRank: 1 } });
    return { event, tournament, userId };
  }

  test("create answers without the sync columns (and accepts them as input)", async () => {
    const { event, tournament } = await seed();
    expectNoSyncColumns(tournament, "tournament.create");
    expectNoSyncColumns(event, "event.create");
  });

  test("whole-row reads omit them: findUnique, findFirst, findMany, nested include", async () => {
    const db = getDb();
    const { event, tournament } = await seed();
    expectNoSyncColumns(await db.tournament.findUnique({ where: { id: tournament.id } }), "findUnique");
    expectNoSyncColumns(await db.tournament.findFirst({ where: { id: tournament.id } }), "findFirst");
    for (const t of await db.tournament.findMany({ where: { id: tournament.id } })) expectNoSyncColumns(t, "findMany");
    expectNoSyncColumns(await db.event.findUnique({ where: { id: event.id } }), "event.findUnique");
    const player = await db.player.findFirst({ where: { tournamentId: tournament.id }, include: { tournament: true } });
    expectNoSyncColumns(player?.tournament, "player include tournament");
    const withChildren = await db.event.findUnique({ where: { id: event.id }, include: { tournaments: true } });
    expectNoSyncColumns(withChildren, "event include");
    expectNoSyncColumns(withChildren?.tournaments[0], "event include tournaments");
  });

  test("update / upsert / delete answers omit them; the write itself is stored", async () => {
    const db = getDb();
    const { tournament } = await seed();
    const updated = await db.tournament.update({ where: { id: tournament.id }, data: { syncRevision: 9, name: "U" } });
    expectNoSyncColumns(updated, "update");
    const stored = await db.tournament.findUnique({ where: { id: tournament.id }, select: { syncRevision: true } });
    expect(stored?.syncRevision).toBe(9);
    const deleted = await db.tournament.delete({ where: { id: tournament.id } });
    expectNoSyncColumns(deleted, "delete");
  });

  test("inside an interactive transaction the tx client omits them too", async () => {
    const db = getDb();
    const { tournament } = await seed();
    const row = await db.$transaction(async (tx) => tx.tournament.findUnique({ where: { id: tournament.id } }));
    expectNoSyncColumns(row, "tx.findUnique");
  });

  test("an explicit select or a per-query omit: false reads them", async () => {
    const db = getDb();
    const { tournament, userId } = await seed();
    const selected = await db.tournament.findUnique({
      where: { id: tournament.id },
      select: { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true, syncRevision: true, syncState: true },
    });
    expect(selected).toMatchObject({ checkedOutById: userId, checkedOutDevice: "laptop", syncRevision: 4, syncState: "{}" });
    const unOmitted = await db.tournament.findUnique({ where: { id: tournament.id }, omit: { checkedOutAt: false } });
    expect(unOmitted?.checkedOutAt).toBeInstanceOf(Date);
    expect(Object.keys(unOmitted as Row)).not.toContain("syncState");
  });
}
