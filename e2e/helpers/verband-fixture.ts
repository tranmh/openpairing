/**
 * Direct-DB fixture for the DSB organization tree (Verband table) that feeds
 * the public Verband → Bezirk filter selects. Same pg-over-Prisma rationale
 * as db-admin.ts. Codes use a "ZZE2E" prefix so cleanup can't touch real
 * imported rows, and names sort last in the dropdowns (de collation).
 */
import { Client } from "pg";
import { readDatabaseUrl } from "./rating-list-fixture";

export interface VerbandFixtureRow {
  code: string;
  lvCode: string;
  parentCode: string | null;
  name: string;
}

/** A Landesverband with one Bezirk, and one without any Bezirke (the Berlin
 *  shape — clubs hang directly under the LV). */
export const VERBAND_FIXTURE: VerbandFixtureRow[] = [
  { code: "ZZE2EL1", lvCode: "Z", parentCode: "000", name: "ZZ E2E Verband Alpha" },
  { code: "ZZE2EB1", lvCode: "Z", parentCode: "ZZE2EL1", name: "ZZ E2E Bezirk Eins" },
  { code: "ZZE2EB2", lvCode: "Z", parentCode: "ZZE2EL1", name: "ZZ E2E Bezirk Zwei" },
  { code: "ZZE2EL2", lvCode: "Y", parentCode: "000", name: "ZZ E2E Verband Ohne" },
];

async function withClient<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const url = readDatabaseUrl();
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function insertVerbandFixture(): Promise<void> {
  await withClient(async (c) => {
    for (const row of VERBAND_FIXTURE) {
      await c.query(
        `INSERT INTO "Verband" (code, "lvCode", "parentCode", name)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO UPDATE
           SET "lvCode" = $2, "parentCode" = $3, name = $4`,
        [row.code, row.lvCode, row.parentCode, row.name],
      );
    }
  });
}

/** Synthetic ranking rows stamped with the fixture's org codes, so specs can
 *  assert that lv/bezirk filters actually NARROW result sets (the org tree
 *  alone only proves the selects render). Same ZZE2E prefix contract. */
export const RANKING_FIXTURE = [
  { personKey: "ZZE2EP1", name: "ZZ E2E Spieler Eins", dwz: 1712, lvCode: "ZZE2EL1", bezirkCode: "ZZE2EB1" },
  { personKey: "ZZE2EP2", name: "ZZ E2E Spieler Zwei", dwz: 1623, lvCode: "ZZE2EL1", bezirkCode: "ZZE2EB2" },
  { personKey: "ZZE2EP3", name: "ZZ E2E Spieler Drei", dwz: 1534, lvCode: "ZZE2EL2", bezirkCode: null },
] as const;

export const CLUB_FIXTURE = [
  { clubKey: "ZZE2EC1", slug: "zze2e-verein-eins", name: "ZZ E2E Verein Eins", lvCode: "ZZE2EL1", bezirkCode: "ZZE2EB1" },
  { clubKey: "ZZE2EC2", slug: "zze2e-verein-zwei", name: "ZZ E2E Verein Zwei", lvCode: "ZZE2EL2", bezirkCode: null },
] as const;

export async function insertRankingOrgFixture(): Promise<void> {
  await withClient(async (c) => {
    for (const club of CLUB_FIXTURE) {
      await c.query(
        `INSERT INTO "Club" (id, slug, name, "clubKey", "lvCode", "bezirkCode", "memberCount", "computedAt")
         VALUES ('c' || $1, $2, $3, $1, $4, $5, 1, now())
         ON CONFLICT ("clubKey") DO UPDATE
           SET "lvCode" = $4, "bezirkCode" = $5, name = $3`,
        [club.clubKey, club.slug, club.name, club.lvCode, club.bezirkCode],
      );
    }
    for (const row of RANKING_FIXTURE) {
      await c.query(
        `INSERT INTO "RankingEntry"
           (id, "personKey", name, dwz, "lvCode", "bezirkCode", active, "computedAt")
         VALUES ('r' || $1, $1, $2, $3, $4, $5, true, now())
         ON CONFLICT ("personKey") DO UPDATE
           SET dwz = $3, "lvCode" = $4, "bezirkCode" = $5, active = true`,
        [row.personKey, row.name, row.dwz, row.lvCode, row.bezirkCode],
      );
    }
  });
}

export async function deleteVerbandFixture(): Promise<void> {
  await withClient(async (c) => {
    await c.query(`DELETE FROM "RankingEntry" WHERE "personKey" LIKE 'ZZE2E%'`);
    await c.query(`DELETE FROM "Club" WHERE "clubKey" LIKE 'ZZE2E%'`);
    await c.query(`DELETE FROM "Verband" WHERE code LIKE 'ZZE2E%'`);
  });
}

/**
 * Club row whose clubKey matches a rating-list vkz, so the NEXT rankings
 * refresh stamps that vkz's persons with the given lvCode. Lets refresh-path
 * specs scope their public queries (?lv=...) to their own fixture instead of
 * hunting page 1 of a possibly fully-imported dev DB. ZZE2E slug/name
 * contract; delete by vkz in the spec's finally.
 */
export async function insertVkzClubFixture(args: {
  vkz: string;
  lvCode: string;
}): Promise<void> {
  await withClient((c) =>
    c.query(
      `INSERT INTO "Club" (id, slug, name, "clubKey", "lvCode", "memberCount", "computedAt")
       VALUES ('c-vkz-' || $1, 'zze2e-vkz-' || $1, 'ZZ E2E Verein ' || $1, 'vkz:' || $1, $2, 1, now())
       ON CONFLICT ("clubKey") DO UPDATE SET "lvCode" = $2`,
      [args.vkz, args.lvCode],
    ),
  );
}

export async function deleteVkzClubFixture(vkz: string): Promise<void> {
  await withClient((c) =>
    c.query(`DELETE FROM "Club" WHERE "clubKey" = 'vkz:' || $1`, [vkz]),
  );
}
