import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { isOfflineProfile } from "@/lib/offline/profile";
import { createOfflinePrismaClient } from "@/lib/offline/client";
import { SYNC_COLUMNS_OMIT } from "@/lib/offline/sync-columns";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

/**
 * Both profiles omit the offline sync's columns of `Tournament` / `Event`
 * from every result by default (Prisma's global `omit`, `SYNC_COLUMNS_OMIT`;
 * docs/plans/offline-single-binary.md, finding 51): a whole-row read answers
 * exactly what it answered before the sync existed, so no API answer, export
 * or snapshot of the hosted platform carries them. A read that needs one
 * names it in an explicit `select` (or `omit: { col: false }`).
 *
 * The client keeps the plain `PrismaClient` type: the omit-typed client is
 * not assignable to the `PrismaClient` / `Tournament` parameters across the
 * code base. So the type still lists the nine columns on a whole-row result,
 * where they are absent at run time — only the sync code reads them, always
 * through an explicit `select` (`src/lib/offline/__tests__/global-omit.test.ts`
 * proves the run-time behaviour on the real client).
 */
/**
 * The global omit of both clients: the sync columns (above), and
 * `Team.squadSnapshot` (team leagues, Phase 4 review finding M2) — the club's
 * squad list a checked-out division carries. A whole-row Team read (team
 * lists, the teams page's client props, the tournament GET) never hands it
 * out; the few readers that need it select it (`lineup-load.ts`), or the
 * backup and the test copy, which carry it, say `omit: { squadSnapshot: false }`.
 * `Player.wamRatingBoost` likewise: the director's correction of a rating for
 * the WAM group draw is no public fact; only the draw (`src/lib/wam/`), the
 * backup and the test copy read it.
 */
export const DB_GLOBAL_OMIT = { ...SYNC_COLUMNS_OMIT, team: { squadSnapshot: true }, player: { wamRatingBoost: true } } as const;

function createPrismaClient(): PrismaClient {
  // The offline profile (docs/plans/offline-single-binary.md): PGlite behind
  // the same PrismaClient; its adapter is loaded on the first connect.
  if (isOfflineProfile()) return createOfflinePrismaClient(PrismaClient, DB_GLOBAL_OMIT) as unknown as PrismaClient;
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  return new PrismaClient({ adapter, omit: DB_GLOBAL_OMIT }) as unknown as PrismaClient;
}

export const db = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
