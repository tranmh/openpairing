/**
 * The offline sync's payload (docs/plans/offline-single-binary.md, Phase 3a,
 * "Wire format"): the tournament's backup JSON (`buildBackupJson`) with every
 * row's own `id` (`syncIds`), plus a `sync` section with the Tournament
 * columns a backup does not carry but a push may change
 * (`PUSHED_TOURNAMENT_COLUMNS`, ./sync-columns.ts).
 *
 * The same payload goes both ways: the checkout answers it, the binary
 * imports it with its ids (`importSyncPayload`, ./import-sync.ts), and every
 * push sends the binary's back (`runPush`, ./push-apply.ts).
 */
import { inLeagueSeason } from "@/lib/league/season-fact";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { BACKUP_FORMAT_VERSION, buildBackupJson, type BackupReadClient } from "@/lib/backup";
import { backupSchema, type BackupPayload } from "@/lib/validations/backup";
import { RECORD_ID_RE } from "@/lib/record-id";
import { PUSHED_TOURNAMENT_COLUMNS } from "./sync-columns";

/** The `sync` section's version (bumped with an incompatible change of it). */
export const SYNC_SECTION_VERSION = 1;

/** The largest payload a push accepts (a 500-player, 15-round Swiss is a few MB). */
export const SYNC_PAYLOAD_MAX_BYTES = 64 * 1024 * 1024;

/**
 * The id of a row a payload CARRIES: lowercase base 36, 20–40 characters —
 * never a path or URL separator, so an id can name nothing but a row. Wider
 * than a record id on purpose: a tournament checked out from the server is
 * imported with whatever ids the server has (legacy shapes included) and
 * pushed back with them. An id the server would CREATE from a payload must
 * be a record id (`RECORD_ID_RE`; `clientIdRefusal` below, finding 70).
 */
export const PAYLOAD_ROW_ID_RE = /^[a-z0-9]{20,40}$/;
const ROW_ID = PAYLOAD_ROW_ID_RE;

type Rec = Record<string, unknown>;
const asArray = (v: unknown): Rec[] => (Array.isArray(v) ? (v as Rec[]) : []);
const isRec = (v: unknown): v is Rec => v !== null && typeof v === "object" && !Array.isArray(v);

/** The carried models of a payload, by the Prisma delegate name. */
export const SYNC_ROW_MODELS = [
  "subgroup", "player", "team", "teamMember", "teamPenalty", "stage", "stageGroup", "stageSlot",
  "round", "pairing", "teamPairing", "boardPairing", "matchLineup", "onlineGame", "excludedRound",
  "registration", "teamRegistration", "checkIn", "tiebreakConfig", "categoryConfig",
  "roundSchedule", "reportLayout", "forbiddenPair", "prizeConfig",
] as const;

export type SyncRowModel = (typeof SYNC_ROW_MODELS)[number];

/** Every row of a payload with the model it is written to (ids may be missing: the schema checks). */
export function payloadRows(data: Rec): { model: SyncRowModel; row: Rec }[] {
  const out: { model: SyncRowModel; row: Rec }[] = [];
  const add = (model: SyncRowModel, rows: unknown) => {
    for (const row of asArray(rows)) out.push({ model, row });
  };
  add("subgroup", data.subgroups);
  add("player", data.players);
  for (const team of asArray(data.teams)) {
    out.push({ model: "team", row: team });
    add("teamMember", team.members);
    add("teamPenalty", team.penalties);
  }
  for (const stage of asArray(data.stages)) {
    out.push({ model: "stage", row: stage });
    add("stageGroup", stage.groups);
    add("stageSlot", stage.slots);
  }
  for (const round of asArray(data.rounds)) {
    out.push({ model: "round", row: round });
    for (const p of asArray(round.pairings)) {
      out.push({ model: "pairing", row: p });
      if (isRec(p.onlineGame)) out.push({ model: "onlineGame", row: p.onlineGame });
    }
    for (const tp of asArray(round.teamPairings)) {
      out.push({ model: "teamPairing", row: tp });
      for (const bp of asArray(tp.boardPairings)) {
        out.push({ model: "boardPairing", row: bp });
        if (isRec(bp.onlineGame)) out.push({ model: "onlineGame", row: bp.onlineGame });
      }
      add("matchLineup", tp.lineups);
    }
    add("excludedRound", round.excludedRounds);
  }
  add("registration", data.registrations);
  add("teamRegistration", data.teamRegistrations);
  add("checkIn", data.checkIns);
  add("tiebreakConfig", data.tiebreakConfigs);
  add("categoryConfig", data.categoryConfigs);
  add("roundSchedule", data.roundSchedules);
  add("reportLayout", data.reportLayouts);
  add("forbiddenPair", data.forbiddenPairs);
  add("prizeConfig", data.prizeConfigs);
  return out;
}

/** The ids of a payload, per model. */
export function payloadIds(data: Rec): Record<SyncRowModel, string[]> {
  const out = Object.fromEntries(SYNC_ROW_MODELS.map((m) => [m, [] as string[]])) as Record<SyncRowModel, string[]>;
  for (const { model, row } of payloadRows(data)) if (typeof row.id === "string") out[model].push(row.id);
  return out;
}

const syncSectionSchema = z.object({
  version: z.literal(SYNC_SECTION_VERSION),
  tournament: z
    .object({
      fideEventCode: z.string().max(100).nullable().optional(),
      registrationOpen: z.boolean().optional(),
      registrationDeadline: z.union([z.string(), z.date()]).nullable().optional(),
      isInviteOnly: z.boolean().optional(),
      fideMode: z.enum(["NONE", "ACTIVE", "REVOKED"]).optional(),
      fideModeRevokedAt: z.union([z.string(), z.date()]).nullable().optional(),
    })
    .strict(),
  /**
   * The tournament is a division of a league season (team leagues, Phase 6
   * review m1): set only then. The binary holds no season; its checkout
   * import keeps this as `Tournament.remoteLeagueSeason`, which the
   * division's own pages and table rule read (`inLeagueSeason`). Unknown to an
   * older binary (the outer object is not strict); a server ignores it.
   */
  leagueSeason: z.literal(true).optional(),
});

export type SyncPayload = BackupPayload & { sync: z.infer<typeof syncSectionSchema> };

/**
 * The payload as strictly as a restore validates a backup (`backupSchema`,
 * every issue of it reported), plus: the tournament names its id, every row
 * carries a well-formed id, no id twice within a model, and the `sync`
 * section. The value is the input itself (`backupSchema` strips unknown keys
 * of a few nested rows — a roster's member — and would drop their ids; it
 * transforms nothing else, so the checked input is what it would give).
 */
export const syncPayloadSchema = z.custom<SyncPayload>((v) => isRec(v)).superRefine((raw, ctx) => {
  const backup = backupSchema.safeParse(raw);
  if (!backup.success) {
    for (const issue of backup.error.issues) ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
    return;
  }
  const rec = raw as unknown as Rec;
  const sync = syncSectionSchema.safeParse(rec.sync);
  if (!sync.success) {
    for (const issue of sync.error.issues) ctx.addIssue({ code: "custom", path: ["sync", ...issue.path], message: issue.message });
  }
  const tournament = rec.tournament as Rec;
  if (typeof tournament.id !== "string" || !ROW_ID.test(tournament.id)) {
    ctx.addIssue({ code: "custom", path: ["tournament", "id"], message: "the sync payload names its tournament's id" });
  }
  const seen = new Map<SyncRowModel, Set<string>>();
  for (const { model, row } of payloadRows(rec)) {
    const id = row.id;
    if (typeof id !== "string" || !ROW_ID.test(id)) {
      ctx.addIssue({ code: "custom", path: [model], message: `every ${model} row of a sync payload carries its id` });
      return;
    }
    const ids = seen.get(model) ?? new Set<string>();
    if (ids.has(id)) {
      ctx.addIssue({ code: "custom", path: [model], message: `${model} id ${id} appears twice` });
      return;
    }
    ids.add(id);
    seen.set(model, ids);
  }
});

/** The client a payload is built with (needs the Tournament delegate only). */
export type SyncReadClient = BackupReadClient;

/**
 * The sync payload of a tournament: its backup with ids, plus the `sync`
 * section; null when the tournament does not exist.
 */
export async function buildSyncPayload(tournamentId: string, client?: SyncReadClient): Promise<SyncPayload | null> {
  const backup = await buildBackupJson(tournamentId, { syncIds: true, client });
  if (!backup) return null;
  const reader = (client ?? (await import("@/lib/db")).db) as SyncReadClient;
  const row = (await reader.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      ...Object.fromEntries(PUSHED_TOURNAMENT_COLUMNS.map((c) => [c, true])),
      remoteLeagueSeason: true,
      event: { select: { kind: true } },
    } as Prisma.TournamentSelect,
  })) as Rec | null;
  if (!row) return null;
  const tournament = Object.fromEntries(PUSHED_TOURNAMENT_COLUMNS.map((c) => [c, row[c] ?? null]));
  const leagueSeason = inLeagueSeason(row as Parameters<typeof inLeagueSeason>[0]);
  return {
    ...backup,
    sync: { version: SYNC_SECTION_VERSION, tournament, ...(leagueSeason ? { leagueSeason: true } : {}) },
  } as unknown as SyncPayload;
}

/**
 * A payload through JSON (what the wire does to it): dates become strings.
 * The writers accept both; tests use this to compare like with like.
 */
export function overTheWire<T>(payload: T): T {
  return JSON.parse(JSON.stringify(payload)) as T;
}

/** Where the rows of a model belong to tournament `t` (for the foreign-id check). */
export function ownRowsWhere(model: SyncRowModel, t: string): Rec {
  switch (model) {
    case "teamMember":
      return { team: { tournamentId: t } };
    case "stageGroup":
    case "stageSlot":
      return { stage: { tournamentId: t } };
    case "pairing":
    case "teamPairing":
    case "excludedRound":
      return { round: { tournamentId: t } };
    case "boardPairing":
      return { teamPairing: { round: { tournamentId: t } } };
    default:
      return { tournamentId: t };
  }
}

type CountDelegate = { count(args: { where: Rec }): Promise<number> };

/**
 * The first model whose payload ids name a row of ANOTHER tournament (an id
 * collision or a forged payload): such a payload is refused before anything
 * is written, so a push never moves or overwrites a foreign row. Null when
 * every id is new or this tournament's own.
 */
export async function foreignIdCollision(
  tx: Prisma.TransactionClient,
  tournamentId: string,
  data: Rec,
): Promise<SyncRowModel | null> {
  const ids = payloadIds(data);
  const delegates = tx as unknown as Record<SyncRowModel, CountDelegate>;
  for (const model of SYNC_ROW_MODELS) {
    const list = ids[model];
    for (let i = 0; i < list.length; i += 5000) {
      const chunk = list.slice(i, i + 5000);
      const foreign = await delegates[model].count({
        where: { id: { in: chunk }, NOT: ownRowsWhere(model, tournamentId) },
      });
      if (foreign > 0) return model;
    }
  }
  return null;
}

/** The server's version of the sync protocol: the backup format and the database's migration head. */
export interface SyncVersion {
  backupVersion: string;
  migrationHead: string;
}

/**
 * This server's (or binary's) sync version. The migration head is the newest
 * migration applied to its database — PostgreSQL by `prisma migrate deploy`,
 * PGlite by the offline runner, both in `_prisma_migrations`; after a start
 * it is the code's newest migration (one code base).
 */
export async function readSyncVersion(client: { $queryRawUnsafe<T = unknown>(q: string): Promise<T> }): Promise<SyncVersion> {
  const rows = await client.$queryRawUnsafe<{ migration_name: string }[]>(
    `SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name DESC LIMIT 1`,
  );
  return { backupVersion: BACKUP_FORMAT_VERSION, migrationHead: rows[0]?.migration_name ?? "" };
}

/** Why the ids of a payload may not be created on the server (finding 70). */
export type ClientIdProblem =
  | { code: "SYNC_ID_NOT_RECORD_ID"; model: SyncRowModel | "tournament"; id: string }
  | { code: "SYNC_ID_COLLISION"; model: "publicSlug"; id: string };

/**
 * The server creates rows with the ids a client sends (upload, the push's new
 * rows, a tournament made inside an event taken offline). Every id it would
 * CREATE must be a record id (`RECORD_ID_RE`: "c" + 24, the shape the public
 * slug rule refuses), so an uploaded row can never take the URL of another
 * record in the public `publicSlug OR id` lookups, nor squat a slug before it
 * is chosen. Ids that already exist as this tournament's own rows (a
 * tournament that came DOWN from the server, legacy shapes included) are not
 * created by the client and pass. A new tournament's id must also not equal
 * any stored public slug (Tournament, Event: a slug stored before the slug
 * rule existed may be id-shaped).
 *
 * `existingTournamentId` = the tournament the payload updates; null = the
 * payload creates its tournament (every id is new). Run inside the writer's
 * transaction, before anything is written.
 */
export async function clientIdProblem(
  tx: Prisma.TransactionClient,
  existingTournamentId: string | null,
  data: Rec,
): Promise<ClientIdProblem | null> {
  const tournamentId = (data.tournament as Rec | undefined)?.id;
  if (existingTournamentId === null) {
    if (typeof tournamentId !== "string" || !RECORD_ID_RE.test(tournamentId)) {
      return { code: "SYNC_ID_NOT_RECORD_ID", model: "tournament", id: String(tournamentId) };
    }
    const slugTaken =
      (await tx.tournament.count({ where: { publicSlug: tournamentId } })) +
      (await tx.event.count({ where: { publicSlug: tournamentId } }));
    if (slugTaken > 0) return { code: "SYNC_ID_COLLISION", model: "publicSlug", id: tournamentId };
  }
  const ids = payloadIds(data);
  const delegates = tx as unknown as Record<SyncRowModel, { findMany(args: { where: Rec; select: { id: true } }): Promise<{ id: string }[]> }>;
  for (const model of SYNC_ROW_MODELS) {
    const odd = ids[model].filter((id) => !RECORD_ID_RE.test(id));
    if (odd.length === 0) continue;
    if (existingTournamentId === null) return { code: "SYNC_ID_NOT_RECORD_ID", model, id: odd[0] };
    const own = new Set(
      (await delegates[model].findMany({ where: { id: { in: odd }, ...ownRowsWhere(model, existingTournamentId) }, select: { id: true } })).map((r) => r.id),
    );
    const created = odd.find((id) => !own.has(id));
    if (created !== undefined) return { code: "SYNC_ID_NOT_RECORD_ID", model, id: created };
  }
  return null;
}
