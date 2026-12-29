/**
 * Portal64 → OpenPairing2 ETL (WP1 + WP2 of
 * docs/plans/portal64-legacy-dwz-migration.md).
 *
 * Streams the two restored legacy MySQL databases (`mvdsb` member master data,
 * `portal64_bdw` DWZ evaluations) into the additive `Legacy*` Postgres tables,
 * then flattens the evaluations into `RatingHistorySnapshot` so ~14 years of
 * DWZ history light up the existing charts/percentiles/milestones with zero UI
 * changes.
 *
 * ── Prerequisites ─────────────────────────────────────────────────────────
 *   1. Restore the dump into a LOCAL throwaway MySQL (docker), e.g.
 *        docker run --rm -d -p 3307:3306 -e MYSQL_ROOT_PASSWORD=legacy \
 *          -e MYSQL_DATABASE=mvdsb --name portal64-mysql mysql:8
 *        mysql -h 127.0.0.1 -P 3307 -u root -plegacy mvdsb        < mvdsb.sql
 *        mysql -h 127.0.0.1 -P 3307 -u root -plegacy portal64_bdw < bdw.sql
 *   2. The MySQL driver is NOT a dependency of this app — it is only needed
 *      for this one-shot migration:
 *        npm i -D mysql2          # do NOT commit it to package.json
 *   3. Apply the schema migration:
 *        npx prisma migrate deploy
 *
 * ── Usage ─────────────────────────────────────────────────────────────────
 *   LEGACY_MYSQL_URL_MVDSB="mysql://root:legacy@127.0.0.1:3307/mvdsb" \
 *   LEGACY_MYSQL_URL_BDW="mysql://root:legacy@127.0.0.1:3307/portal64_bdw" \
 *   npx tsx scripts/import-portal64-dump.ts [options]
 *
 *   --batch-size=N   rows per read/COPY batch (default 5000)
 *   --limit=N        stop after N source rows per table (smoke runs)
 *   --only=a,b,c     run a subset of: persons, tournaments, evaluations,
 *                    games, memberships, flatten (default: all, in that order)
 *
 * Idempotent + resumable: every write is COPY → temp table →
 * INSERT…SELECT…ON CONFLICT DO NOTHING keyed on the legacy id (or the
 * snapshot's natural key), so an interrupted run is restarted by simply
 * re-running the command.
 *
 * Refuses to run against anything but localhost — like
 * scripts/simulate-dwz-sync.ts, this is a local migration harness.
 *
 * Memory: the person-key map (legacy person id → PKZ) is held in RAM for the
 * whole run (~500k entries ≈ 100 MB). Run with
 * `NODE_OPTIONS=--max-old-space-size=4096` on a big dump.
 */
import "dotenv/config";
import { Client } from "pg";
import { withRatingListSyncLock } from "@/lib/rating-lists/sync-lock";
import { buildLegacyKeyBridge } from "@/lib/legacy-import/bridge";
import { copyInsertBatch } from "@/lib/legacy-import/copy-insert";
import {
  evaluationSpec,
  gameSpec,
  membershipSpec,
  personSpec,
  snapshotSpec,
  tournamentSpec,
  type SnapshotLoadRow,
  type TournamentLoadRow,
} from "@/lib/legacy-import/load-specs";
import {
  mapPerson,
  type MappedPerson,
  type MembershipKeyCandidate,
  type RawPersonRow,
} from "@/lib/legacy-import/map-person";
import {
  mapTournament,
  type RawTournamentRow,
} from "@/lib/legacy-import/map-tournament";
import {
  mapEvaluation,
  type MappedEvaluation,
  type RawEvaluationRow,
  type TournamentRef,
} from "@/lib/legacy-import/map-evaluation";
import {
  mapGame,
  type MappedGame,
  type RawResultsRow,
} from "@/lib/legacy-import/map-game";
import {
  mapMembership,
  type MappedMembership,
  type RawMembershipRow,
} from "@/lib/legacy-import/map-membership";
import {
  flattenEvaluationsToSnapshots,
  type FlattenableEvaluation,
} from "@/lib/legacy-import/flatten-history";

// ─── CLI + guards ─────────────────────────────────────────────────────────

const ALL_STAGES = [
  "persons",
  "tournaments",
  "evaluations",
  "games",
  "memberships",
  "flatten",
] as const;
type Stage = (typeof ALL_STAGES)[number];

function argValue(name: string): string | null {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
}

const BATCH_SIZE = Number(argValue("batch-size") ?? 5000);
const LIMIT = argValue("limit") ? Number(argValue("limit")) : Infinity;
const ONLY = argValue("only");
const STAGES: Stage[] = ONLY
  ? (ONLY.split(",").map((s) => s.trim()) as Stage[])
  : [...ALL_STAGES];

for (const stage of STAGES) {
  if (!ALL_STAGES.includes(stage)) {
    console.error(
      `[portal64-import] Unknown stage "${stage}". Known: ${ALL_STAGES.join(", ")}`,
    );
    process.exit(1);
  }
}

function isLocal(url: string): boolean {
  return /localhost|127\.0\.0\.1|::1/.test(url);
}

const PG_URL = process.env.DATABASE_URL ?? "";
const MVDSB_URL = process.env.LEGACY_MYSQL_URL_MVDSB ?? "";
const BDW_URL = process.env.LEGACY_MYSQL_URL_BDW ?? "";

if (!isLocal(PG_URL)) {
  console.error("[portal64-import] DATABASE_URL is not local — refusing to run.");
  process.exit(1);
}
for (const [name, url] of [
  ["LEGACY_MYSQL_URL_MVDSB", MVDSB_URL],
  ["LEGACY_MYSQL_URL_BDW", BDW_URL],
] as const) {
  if (!url) {
    console.error(`[portal64-import] ${name} is not set.`);
    process.exit(1);
  }
  if (!isLocal(url)) {
    console.error(`[portal64-import] ${name} is not local — refusing to run.`);
    process.exit(1);
  }
}

const t0 = Date.now();
let last = t0;
function log(line: string) {
  const now = Date.now();
  const total = ((now - t0) / 1000).toFixed(1).padStart(7);
  const delta = ((now - last) / 1000).toFixed(1).padStart(6);
  last = now;
  console.log(`[+${total}s Δ${delta}s] ${line}`);
}

// ─── mysql2 (dev-only, dynamically loaded) ────────────────────────────────

interface MysqlConnection {
  query(sql: string, values?: unknown[]): Promise<[unknown[], unknown]>;
  end(): Promise<void>;
}

/**
 * mysql2 is deliberately NOT in package.json — the app never talks to MySQL,
 * only this one-shot migration does. Loaded through a computed specifier so
 * the bundler/type-checker doesn't demand it either.
 */
async function connectMysql(url: string): Promise<MysqlConnection> {
  const specifier = "mysql2/promise";
  let mod: {
    createConnection: (config: {
      uri: string;
      dateStrings: boolean;
    }) => Promise<MysqlConnection>;
  };
  try {
    mod = (await import(specifier)) as unknown as typeof mod;
  } catch {
    throw new Error(
      "mysql2 is not installed. It is intentionally not a dependency of this " +
        "app (only this legacy migration needs it). Install it locally and " +
        "re-run:\n\n  npm i -D mysql2\n\nDo not commit it to package.json.",
    );
  }
  // dateStrings: DATE/DATETIME must arrive as strings so toDateOrNull's
  // UTC-pinning string path handles them — mysql2's own Date parsing depends
  // on the process TZ.
  return mod.createConnection({ uri: url, dateStrings: true });
}

async function queryRows<T>(
  conn: MysqlConnection,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const [rows] = await conn.query(sql, params);
  return rows as T[];
}

/**
 * Keyset-paginated stream over a legacy table. Ordering on the numeric primary
 * key keeps the read O(1) per page (no OFFSET scan) and makes an interrupted
 * run cheap to restart.
 */
async function* streamByKeyset<T extends { id: number }>(
  conn: MysqlConnection,
  select: string,
  idColumn = "id",
): AsyncGenerator<T[]> {
  let cursor = 0;
  let seen = 0;
  for (;;) {
    const pageSize = Math.min(BATCH_SIZE, LIMIT - seen);
    if (pageSize <= 0) return;
    const rows = await queryRows<T>(
      conn,
      `${select} WHERE ${idColumn} > ? ORDER BY ${idColumn} LIMIT ?`,
      [cursor, pageSize],
    );
    if (rows.length === 0) return;
    cursor = Number(rows[rows.length - 1].id);
    seen += rows.length;
    yield rows;
    if (rows.length < pageSize) return;
  }
}

// ─── Report ───────────────────────────────────────────────────────────────

interface StageCounts {
  read: number;
  mapped: number;
  inserted: number;
  skipped: Record<string, number>;
}

function newCounts(): StageCounts {
  return { read: 0, mapped: 0, inserted: 0, skipped: {} };
}

function bump(counts: StageCounts, reason: string) {
  counts.skipped[reason] = (counts.skipped[reason] ?? 0) + 1;
}

const report = {
  persons: newCounts(),
  tournaments: newCounts(),
  evaluations: newCounts(),
  games: newCounts(),
  memberships: newCounts(),
  snapshots: newCounts(),
  datenschutzExcluded: 0,
  verstorbenExcluded: 0,
  noPkzResidue: 0,
  fallbackKeysUsed: 0,
  snapshotCollisions: 0,
  bridgedSubjects: 0,
  bridgeAmbiguous: 0,
  bridgedSnapshotRows: 0,
};

// ─── Stages ───────────────────────────────────────────────────────────────

/** legacy `person.id` → identity key (PKZ or `VKZ-Spielernummer`). */
const personKeys = new Map<number, string>();
/** legacy `organisation.id` → VKZ. */
const orgVkz = new Map<number, string>();
/** legacy `tournamentmaster.id` → { legacyId, observedAt }. */
const tournamentRefs = new Map<number, TournamentRef>();

const personLookup = (id: number) => personKeys.get(id) ?? null;
const orgLookup = (id: number) => orgVkz.get(id) ?? null;
const tournamentLookup = (id: number) => tournamentRefs.get(id) ?? null;

async function loadOrganisations(mvdsb: MysqlConnection) {
  const rows = await queryRows<{ id: number; vkz: string | null }>(
    mvdsb,
    "SELECT id, vkz FROM organisation",
  );
  for (const row of rows) {
    const vkz = row.vkz?.trim();
    if (vkz) orgVkz.set(Number(row.id), vkz);
  }
  log(`organisation: ${orgVkz.size} VKZ codes cached.`);
}

/**
 * Fallback keys for the (small) set of persons that carry no PKZ: their most
 * recent membership yields `VKZ-Spielernummer`, the same shape as
 * `RatingListEntry.nationalId`. Open periods (`bis IS NULL`) win, then the
 * latest `von`.
 */
async function loadMembershipFallbacks(
  mvdsb: MysqlConnection,
): Promise<Map<number, MembershipKeyCandidate>> {
  const rows = await queryRows<{
    person: number;
    vkz: string | null;
    spielernummer: string | number | null;
  }>(
    mvdsb,
    `SELECT m.person AS person, o.vkz AS vkz, m.spielernummer AS spielernummer
       FROM mitgliedschaft m
       JOIN organisation o ON o.id = m.organisation
       JOIN person p ON p.id = m.person
      WHERE p.pkz IS NULL OR p.pkz = ''
      ORDER BY m.person, (m.bis IS NULL) DESC, m.von DESC`,
  );
  const map = new Map<number, MembershipKeyCandidate>();
  for (const row of rows) {
    const key = Number(row.person);
    if (!map.has(key)) {
      map.set(key, { vkz: row.vkz, spielernummer: row.spielernummer });
    }
  }
  log(`mitgliedschaft: ${map.size} PKZ-less persons have a fallback key.`);
  return map;
}

async function importPersons(
  mvdsb: MysqlConnection,
  pg: Client,
  write: boolean,
) {
  const fallbacks = await loadMembershipFallbacks(mvdsb);
  const lookup = (id: number) => fallbacks.get(id) ?? null;
  const counts = report.persons;

  for await (const rows of streamByKeyset<RawPersonRow & { id: number }>(
    mvdsb,
    `SELECT id, pkz, name, vorname, geburtsdatum, titel, geschlecht, nation,
            idfide, datenschutz, verstorben, status
       FROM person`,
  )) {
    counts.read += rows.length;
    const batch: MappedPerson[] = [];
    for (const row of rows) {
      const result = mapPerson(row, lookup);
      if (result.kind === "excluded") {
        if (result.reason === "datenschutz") report.datenschutzExcluded += 1;
        else report.verstorbenExcluded += 1;
        bump(counts, result.reason);
        continue;
      }
      if (result.kind === "unmatchable") {
        report.noPkzResidue += 1;
        bump(counts, result.reason);
        continue;
      }
      if (result.keySource === "membership-fallback") {
        report.fallbackKeysUsed += 1;
      }
      personKeys.set(Number(row.id), result.person.pkz);
      counts.mapped += 1;
      batch.push(result.person);
    }
    if (write) counts.inserted += await copyInsertBatch(pg, personSpec, batch);
    log(
      `person: read=${counts.read} mapped=${counts.mapped} inserted=${counts.inserted}`,
    );
  }
}

async function importTournaments(
  bdw: MysqlConnection,
  pg: Client,
  write: boolean,
) {
  const counts = report.tournaments;
  for await (const rows of streamByKeyset<RawTournamentRow & { id: number }>(
    bdw,
    `SELECT id, tname, tcode, rounds, finishedOn, computedOn,
            idOrganization AS idOrganisation
       FROM tournamentmaster`,
  )) {
    counts.read += rows.length;
    const batch: TournamentLoadRow[] = [];
    for (const row of rows) {
      const result = mapTournament(row, orgLookup);
      if (result.kind === "skipped") {
        bump(counts, result.reason);
        continue;
      }
      const { observedAt, ...loadRow } = result.tournament;
      tournamentRefs.set(Number(row.id), {
        legacyId: result.tournament.legacyId,
        observedAt,
      });
      counts.mapped += 1;
      batch.push(loadRow);
    }
    if (write) {
      counts.inserted += await copyInsertBatch(pg, tournamentSpec, batch);
    }
    log(
      `tournamentmaster: read=${counts.read} mapped=${counts.mapped} inserted=${counts.inserted}`,
    );
  }
}

async function importEvaluations(bdw: MysqlConnection, pg: Client) {
  const counts = report.evaluations;
  for await (const rows of streamByKeyset<RawEvaluationRow & { id: number }>(
    bdw,
    `SELECT id, idMaster, idPerson, eCoefficient, we, achievement, level,
            games, unratedGames, points, dwzOld, dwzOldIndex, dwzNew, dwzNewIndex
       FROM evaluation`,
  )) {
    counts.read += rows.length;
    const batch: MappedEvaluation[] = [];
    for (const row of rows) {
      const result = mapEvaluation(row, personLookup, tournamentLookup);
      if (result.kind === "skipped") {
        bump(counts, result.reason);
        continue;
      }
      counts.mapped += 1;
      batch.push(result.evaluation);
    }
    counts.inserted += await copyInsertBatch(pg, evaluationSpec, batch);
    log(
      `evaluation: read=${counts.read} mapped=${counts.mapped} inserted=${counts.inserted}`,
    );
  }
}

async function importGames(bdw: MysqlConnection, pg: Client) {
  const counts = report.games;
  for await (const rows of streamByKeyset<{
    id: number;
    idTournament: number | null;
    board: number | null;
    round: number | null;
    appointment: Date | string | null;
    display: string | null;
    pointsWhite: number | string | null;
    pointsBlack: number | string | null;
  }>(
    bdw,
    `SELECT g.id AS id, t.idMaster AS idTournament, g.board AS board,
            a.round AS round, a.appointment AS appointment,
            rd.display AS display, rd.pointsWhite AS pointsWhite,
            rd.pointsBlack AS pointsBlack
       FROM game g
       LEFT JOIN tournament t ON t.id = g.idTournament
       LEFT JOIN appointment a ON a.id = g.idAppointment
       LEFT JOIN resultsDisplay rd ON rd.id = g.idResultsDisplayRating`,
    "g.id",
  )) {
    counts.read += rows.length;

    // One extra query per page pulls both `results` rows (one per colour) for
    // every game in the page — bounded by the page's contiguous id range.
    const firstId = Number(rows[0].id);
    const lastId = Number(rows[rows.length - 1].id);
    const resultRows = await queryRows<RawResultsRow & { idGame: number }>(
      bdw,
      `SELECT id, idPerson, idTournament, idGame, color, points, rating
         FROM results WHERE idGame BETWEEN ? AND ?`,
      [firstId, lastId],
    );
    const byGame = new Map<number, RawResultsRow[]>();
    for (const res of resultRows) {
      const key = Number(res.idGame);
      const list = byGame.get(key);
      if (list) list.push(res);
      else byGame.set(key, [res]);
    }

    const batch: MappedGame[] = [];
    for (const row of rows) {
      const result = mapGame(
        {
          game: {
            id: row.id,
            idTournament: row.idTournament,
            board: row.board,
          },
          results: byGame.get(Number(row.id)) ?? [],
          appointment: { round: row.round, appointment: row.appointment },
          display: {
            display: row.display,
            pointsWhite: row.pointsWhite,
            pointsBlack: row.pointsBlack,
          },
        },
        personLookup,
        tournamentLookup,
      );
      if (result.kind === "skipped") {
        bump(counts, result.reason);
        continue;
      }
      counts.mapped += 1;
      batch.push(result.game);
    }
    counts.inserted += await copyInsertBatch(pg, gameSpec, batch);
    log(
      `game: read=${counts.read} mapped=${counts.mapped} inserted=${counts.inserted}`,
    );
  }
}

async function importMemberships(mvdsb: MysqlConnection, pg: Client) {
  const counts = report.memberships;
  for await (const rows of streamByKeyset<RawMembershipRow & { id: number }>(
    mvdsb,
    `SELECT id, person, organisation, spielernummer, von, bis, stat1, stat2, status
       FROM mitgliedschaft`,
  )) {
    counts.read += rows.length;
    const batch: MappedMembership[] = [];
    for (const row of rows) {
      const result = mapMembership(row, personLookup, orgLookup);
      if (result.kind === "skipped") {
        bump(counts, result.reason);
        continue;
      }
      counts.mapped += 1;
      batch.push(result.membership);
    }
    counts.inserted += await copyInsertBatch(pg, membershipSpec, batch);
    log(
      `mitgliedschaft: read=${counts.read} mapped=${counts.mapped} inserted=${counts.inserted}`,
    );
  }
}

/**
 * WP2 — read the freshly loaded evaluations back out of Postgres (grouped by
 * subject so same-day collisions can be resolved inside one batch) and COPY
 * the flattened rows into `RatingHistorySnapshot`.
 */
async function flattenHistory(pg: Client) {
  const counts = report.snapshots;
  const pageSize = Math.max(BATCH_SIZE, 20000);
  let cursor = "";

  // Legacy PKZ never matches the modern Wertungsportal subject key — bridge
  // through the ZPS number so ~95k active players' history lands on their
  // modern profile. Unbridged (historic-only) subjects keep their PKZ.
  const bridge = await buildLegacyKeyBridge(pg);
  report.bridgedSubjects = bridge.bridged;
  report.bridgeAmbiguous = bridge.ambiguous;
  log(
    `flatten: key bridge covers ${bridge.bridged} legacy PKZ ` +
      `(${bridge.ambiguous} ambiguous, resolved by latest von).`,
  );

  for (;;) {
    const { rows } = await pg.query<{
      legacyId: number;
      pkz: string;
      dwzNew: number;
      dwzNewIndex: number;
      observedAt: Date | null;
    }>(
      `SELECT "legacyId", "pkz", "dwzNew", "dwzNewIndex", "observedAt"
         FROM "LegacyDwzEvaluation"
        WHERE "pkz" > $1
        ORDER BY "pkz", "observedAt"
        LIMIT $2`,
      [cursor, pageSize],
    );
    if (rows.length === 0) break;

    // Hold back the trailing subject unless we've reached the end — its rows
    // may continue into the next page and collisions must be resolved with the
    // whole (subject, day) group in hand.
    const complete = rows.length < pageSize;
    const lastPkz = rows[rows.length - 1].pkz;
    const usable = complete ? rows : rows.filter((r) => r.pkz !== lastPkz);
    if (usable.length === 0) {
      throw new Error(
        `[portal64-import] Subject ${lastPkz} has more than ${pageSize} evaluations — rerun with a larger --batch-size.`,
      );
    }

    counts.read += usable.length;
    const rekeyed = usable.map((row) => {
      const modern = bridge.map.get(row.pkz);
      if (!modern) return row;
      report.bridgedSnapshotRows += 1;
      return { ...row, pkz: modern };
    });
    const flat = flattenEvaluationsToSnapshots(
      rekeyed as FlattenableEvaluation[],
    );
    report.snapshotCollisions += flat.collisions;
    counts.mapped += flat.snapshots.length;
    for (const [reason, n] of Object.entries(flat.skipped)) {
      if (n > 0) counts.skipped[reason] = (counts.skipped[reason] ?? 0) + n;
    }

    const load: SnapshotLoadRow[] = flat.snapshots.map((s) => ({
      subjectKey: s.subjectKey,
      rating: s.rating,
      dwzIndex: s.dwzIndex,
      validityPeriod: s.validityPeriod,
      observedAt: s.observedAt,
    }));
    counts.inserted += await copyInsertBatch(pg, snapshotSpec, load);

    log(
      `flatten: read=${counts.read} snapshots=${counts.mapped} inserted=${counts.inserted} collisions=${report.snapshotCollisions}`,
    );
    if (complete) break;
    cursor = usable[usable.length - 1].pkz;
  }
}

// ─── Report + operator hand-off ───────────────────────────────────────────

function formatSkips(counts: StageCounts): string {
  const entries = Object.entries(counts.skipped);
  if (entries.length === 0) return "—";
  return entries.map(([reason, n]) => `${reason}=${n}`).join(" ");
}

function printReport() {
  const rows: Array<[string, StageCounts]> = [
    ["LegacyPerson", report.persons],
    ["LegacyDwzTournament", report.tournaments],
    ["LegacyDwzEvaluation", report.evaluations],
    ["LegacyDwzGame", report.games],
    ["LegacyMembership", report.memberships],
    ["RatingHistorySnapshot", report.snapshots],
  ];
  console.log("\n─── Portal64 import report ───────────────────────────────");
  for (const [label, counts] of rows) {
    console.log(
      `${label.padEnd(24)} read=${counts.read} mapped=${counts.mapped} ` +
        `inserted=${counts.inserted} already-present=${Math.max(0, counts.mapped - counts.inserted)} ` +
        `skipped[${formatSkips(counts)}]`,
    );
  }
  console.log(
    `\nDatenschutz-excluded persons : ${report.datenschutzExcluded}\n` +
      `Verstorben-excluded persons  : ${report.verstorbenExcluded}\n` +
      `VKZ-Spielernummer fallbacks  : ${report.fallbackKeysUsed}\n` +
      `Unmatchable residue (no PKZ) : ${report.noPkzResidue}\n` +
      `Same-day snapshot collisions : ${report.snapshotCollisions}\n` +
      `Bridged subjects (PKZ→modern): ${report.bridgedSubjects} (${report.bridgeAmbiguous} ambiguous)\n` +
      `Bridged snapshot rows        : ${report.bridgedSnapshotRows}`,
  );
  console.log(`
─── Next steps (WP2 tail) ────────────────────────────────
The legacy rating history now extends ~14 years back, so the derived tables
must be rebuilt. Both jobs are idempotent and take the rating-list sync lock
themselves when triggered through the admin API:

  1. Percentile history — pass {"recompute": true}: months computed BEFORE
     this import (from the then-shorter history) are stale and must be
     rebuilt, not skipped.
       curl -X POST http://localhost:3000/api/admin/percentiles/backfill \\
         -H "Cookie: <ADMIN session cookie>" \\
         -H "Content-Type: application/json" -d '{"recompute": true}'
     or, without the app running:
       npx tsx -e "import('dotenv/config').then(async () => { \\
         const { backfillPercentileSnapshots } = await import('./src/lib/rankings/backfill-percentile-snapshots'); \\
         console.log(await backfillPercentileSnapshots(undefined, { recompute: true })); })"

  2. Milestone crossings — corrects pre-import placeholder crossings in
     place (guarded ON CONFLICT DO UPDATE), no flag needed.
       curl -X POST http://localhost:3000/api/admin/milestones/backfill \\
         -H "Cookie: <ADMIN session cookie>"
     or:
       npx tsx -e "import('dotenv/config').then(async () => { \\
         const { backfillMilestoneCrossings } = await import('./src/lib/rankings/backfill-milestone-crossings'); \\
         console.log(await backfillMilestoneCrossings()); })"

Run 1 before 2 — percentiles are the slower job and milestones read the same
change-log independently.
`);
}

// ─── Main ─────────────────────────────────────────────────────────────────

async function run() {
  const pg = new Client({ connectionString: PG_URL });
  await pg.connect();
  const mvdsb = await connectMysql(MVDSB_URL);
  const bdw = await connectMysql(BDW_URL);

  try {
    log(`Stages: ${STAGES.join(" → ")} (batch=${BATCH_SIZE}, limit=${LIMIT})`);
    await loadOrganisations(mvdsb);

    // The person-key and tournament-ref maps are prerequisites for the child
    // stages, so those scans always run — only the WRITE is stage-gated.
    const needPersons = STAGES.some((s) =>
      ["persons", "evaluations", "games", "memberships"].includes(s),
    );
    if (needPersons) {
      await importPersons(mvdsb, pg, STAGES.includes("persons"));
    }

    const needTournaments = STAGES.some((s) =>
      ["tournaments", "evaluations", "games"].includes(s),
    );
    if (needTournaments) {
      await importTournaments(bdw, pg, STAGES.includes("tournaments"));
    }

    if (STAGES.includes("evaluations")) await importEvaluations(bdw, pg);
    if (STAGES.includes("games")) await importGames(bdw, pg);
    if (STAGES.includes("memberships")) await importMemberships(mvdsb, pg);
    if (STAGES.includes("flatten")) await flattenHistory(pg);

    printReport();
  } finally {
    await mvdsb.end().catch(() => {});
    await bdw.end().catch(() => {});
    await pg.end().catch(() => {});
  }
}

async function main() {
  // Serialize against the daily DWZ/FIDE syncs — the flatten stage writes
  // RatingHistorySnapshot, which the capture step of an import also writes.
  await withRatingListSyncLock("Portal64 legacy import", log, run);
  log(`Total wall clock: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  process.exit(0);
}

main().catch((err) => {
  log(`FAILED: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exit(1);
});
