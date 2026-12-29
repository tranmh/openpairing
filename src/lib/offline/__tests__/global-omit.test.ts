/**
 * Finding 51 (docs/plans/offline-single-binary.md): the offline profile's
 * real client (`src/lib/db.ts` → PGlite, the session wrapper) omits the sync
 * columns from every result; the same cases run on the hosted `PrismaPg`
 * client in `global-omit.integration.test.ts`. Plus the pins of the omit
 * list against Prisma's model fields.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Prisma } from "@/generated/prisma/client";
import { SYNC_COLUMN_NAMES, SYNC_COLUMNS_OMIT, TOURNAMENT_PUSH_FIELDS } from "../sync-columns";
import { defineGlobalOmitCases } from "./helpers/global-omit-cases";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-offline-omit-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const { db } = await import("@/lib/db");

// Finding 77: PGlite's start and the migrations run on the client's first
// query — here, under its own generous hook timeout, not inside the first test.
beforeAll(async () => {
  await db.$queryRaw`SELECT 1`;
}, 240_000);

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("SYNC_COLUMNS_OMIT (pinned against Prisma)", () => {
  test("the nine columns exist on Tournament and on Event, and nowhere else is omitted", () => {
    for (const col of SYNC_COLUMN_NAMES) {
      expect(Object.keys(Prisma.TournamentScalarFieldEnum), col).toContain(col);
      expect(Object.keys(Prisma.EventScalarFieldEnum), col).toContain(col);
    }
    expect(Object.keys(SYNC_COLUMNS_OMIT).sort()).toEqual(["event", "tournament"]);
    // Plus the binary's season fact of a checked-out division (team leagues, Phase 6 review m1): Tournament only.
    expect(Object.keys(Prisma.TournamentScalarFieldEnum)).toContain("remoteLeagueSeason");
    expect(Object.keys(SYNC_COLUMNS_OMIT.tournament).sort()).toEqual([...SYNC_COLUMN_NAMES, "remoteLeagueSeason"].sort());
    expect(Object.keys(SYNC_COLUMNS_OMIT.event).sort()).toEqual([...SYNC_COLUMN_NAMES].sort());
  });

  test("they are exactly the Tournament columns the push table calls the sync state / the binary's link", () => {
    const syncCols = Object.entries(TOURNAMENT_PUSH_FIELDS)
      .filter(([, p]) => p.kind === "server" && /sync state|online original/.test(p.why))
      .map(([f]) => f);
    expect(syncCols.sort()).toEqual([...SYNC_COLUMN_NAMES].sort());
  });

  test("the Event columns beyond the original model are exactly the nine", () => {
    const original = [
      "id", "name", "publicSlug", "description", "location", "latitude", "longitude", "dateFrom", "dateTo",
      "organizer", "website", "email", "heroImageUrl", "createdAt", "updatedAt", "createdById",
      // Team leagues (docs/plans/team-leagues.md, Phase 2): the season columns, not omitted.
      "kind", "seasonLabel", "previousSeasonId",
      // Phase 4: the season's squad-list settings, not omitted (the guest quota,
      // lock-in and lists per player moved to the divisions in the WTO port).
      "squadDeadline", "participationDeadline",
    ];
    const added = Object.keys(Prisma.EventScalarFieldEnum).filter((f) => !original.includes(f));
    expect(added.sort()).toEqual([...SYNC_COLUMN_NAMES].sort());
  });
});

describe("offline profile client (PGlite)", () => {
  defineGlobalOmitCases(() => db, `omit-pglite`);
});
