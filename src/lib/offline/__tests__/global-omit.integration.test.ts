/**
 * Finding 51 (docs/plans/offline-single-binary.md): the hosted client of
 * `src/lib/db.ts` (`PrismaPg`, real PostgreSQL) omits the sync columns from
 * every result — the same cases as the offline profile's PGlite client in
 * `global-omit.test.ts`. Runs only under `npm run test:integration` with
 * DATABASE_URL set to a throwaway database with the migrations applied.
 */
import "dotenv/config";
import { afterAll, describe } from "vitest";
import { db } from "@/lib/db";
import { defineGlobalOmitCases } from "./helpers/global-omit-cases";

const haveDb = Boolean(process.env.DATABASE_URL) && process.env.RUN_INTEGRATION === "1";
const PREFIX = `zz-omit-${Date.now()}`;

afterAll(async () => {
  if (!haveDb) return;
  await db.tournament.deleteMany({ where: { publicSlug: { startsWith: PREFIX } } });
  await db.event.deleteMany({ where: { publicSlug: { startsWith: PREFIX } } });
  await db.user.deleteMany({ where: { id: `${PREFIX}-u` } });
});

describe.skipIf(!haveDb)("hosted client (PrismaPg)", () => {
  defineGlobalOmitCases(() => db, PREFIX);
});
