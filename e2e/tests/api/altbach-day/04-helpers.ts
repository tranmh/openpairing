/**
 * Helpers of the Altbach day scenarios 04 (event moves) and 08 (rehearsal and
 * undo): read-only SQL, the arbiter's player list, the audit trail, the
 * backups list, standings / TRF consistency, the event hub's participant
 * count. Candidates for promotion to `e2e/helpers/` (see the scenario reports).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "pg";
import { expect } from "../../../fixtures/base";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import type { AltbachContext } from "../../../helpers/altbach";
import type { RawResponse } from "../../../helpers/blocks";

// ─── Read-only SQL ────────────────────────────────────────────────────────

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const env = readFileSync(resolve(process.cwd(), ".env"), "utf8");
  const m = env.split("\n").map((l) => l.match(/^DATABASE_URL=(.*)$/)).find(Boolean);
  if (!m) throw new Error("DATABASE_URL is not set");
  return m[1].replace(/^"|"$/g, "");
}

/** One read-only query (a SELECT; the scenarios never write through SQL). */
export async function sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
  if (!/^\s*select\b/i.test(query)) throw new Error("sql(): SELECT only");
  const client = new Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    return (await client.query(query, params)).rows as T[];
  } finally {
    await client.end();
  }
}

// ─── Players ──────────────────────────────────────────────────────────────

/** One row of `GET …/players` (the fields the scenarios read). */
export interface PlayerRow {
  id: string;
  name: string;
  startingRank: number;
  active: boolean;
  email?: string | null;
  group?: string | null;
  subgroupId?: string | null;
  withdrawnAt?: string | null;
  withdrawnReason?: string | null;
  klassenstufe?: string | null;
  ratingNationalAtStart?: number | null;
  [key: string]: unknown;
}

/** `GET …/players`, asserted 200. */
export async function playerRows(driver: TournamentDriver, tid: string): Promise<PlayerRow[]> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/players`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as PlayerRow[]).map((p) => ({ ...p, active: p.active !== false }));
}

/** The rows named `name` in each of `tids` (tournament id, row id, active). */
export async function personRows(
  driver: TournamentDriver,
  tids: readonly string[],
  name: string,
): Promise<{ tid: string; id: string; active: boolean }[]> {
  const out: { tid: string; id: string; active: boolean }[] = [];
  for (const tid of tids) {
    for (const p of await playerRows(driver, tid)) if (p.name === name) out.push({ tid, id: p.id, active: p.active });
  }
  return out;
}

/** `PATCH …/players/{id}` with `body`; not asserted. */
export function patchPlayer(driver: TournamentDriver, tid: string, playerId: string, body: Record<string, unknown>) {
  return driver.rawRequest("PATCH", `/api/tournaments/${tid}/players/${playerId}`, body);
}

/** Map a fixture key to another row id (a copy made by a move), both directions. */
export function remapKey(ctx: AltbachContext, key: string, id: string): void {
  const old = ctx.playerIdByKey.get(key);
  if (old) ctx.keyByPlayerId.delete(old);
  ctx.playerIdByKey.set(key, id);
  ctx.keyByPlayerId.set(id, key);
}

/** Re-read every row id by name (a restore recreates the players with new ids). */
export async function refreshIds(driver: TournamentDriver, ctx: AltbachContext): Promise<void> {
  const rows = await playerRows(driver, ctx.tournamentId);
  const byName = new Map(rows.map((r) => [r.name, r.id]));
  ctx.keyByPlayerId.clear();
  for (const [key] of [...ctx.playerIdByKey]) {
    const p = ctx.fixture.players.find((x) => x.key === key);
    const id = p ? byName.get(p.name) : undefined;
    if (!id) {
      ctx.playerIdByKey.delete(key);
      continue;
    }
    ctx.playerIdByKey.set(key, id);
    ctx.keyByPlayerId.set(id, key);
  }
}

// ─── Rounds ───────────────────────────────────────────────────────────────

/** `GET …/rounds/{n}`; null on 404. */
export async function roundOrNull(driver: TournamentDriver, tid: string, n: number): Promise<RoundData | null> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/${n}`);
  if (res.status === 404) return null;
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as RoundData;
}

/** Every row of round `n` the player is in (a game or a bye). */
export function rowsOf(round: RoundData | null, playerId: string) {
  return (round?.pairings ?? []).filter((p) => p.whitePlayerId === playerId || p.blackPlayerId === playerId);
}

/** The player's single row in round `n`, or undefined. */
export function pairingOf(round: RoundData | null, playerId: string) {
  return rowsOf(round, playerId)[0];
}

/** The rounds that exist (1…n, stops at the first 404). */
export async function existingRounds(driver: TournamentDriver, tid: string): Promise<RoundData[]> {
  const out: RoundData[] = [];
  for (let n = 1; n <= 20; n++) {
    const r = await roundOrNull(driver, tid, n);
    if (!r) break;
    out.push(r);
  }
  return out;
}

// ─── Standings / TRF ──────────────────────────────────────────────────────

/** Score per player id from `GET …/standings`. */
export async function scoreById(driver: TournamentDriver, tid: string): Promise<Map<string, number>> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/standings`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const rows = (res.body as { rows?: { playerId: string; score: number }[] }).rows ?? [];
  return new Map(rows.map((r) => [r.playerId, r.score]));
}

/**
 * Points per player name from a TRF16 text (`001` lines: name in columns
 * 15-47, points in 81-84). By name, not number: the TRF numbers the players
 * 1..n, the app's starting ranks may have gaps (a player moved out before the start).
 */
export function trfPointsByName(trf: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of trf.split("\n")) {
    if (line.startsWith("001")) out.set(line.slice(14, 47).trim(), Number(line.slice(80, 84)));
  }
  return out;
}

/**
 * The standings and the TRF export agree: one `001` line per player row, the
 * TRF points of each player (by name) equal the standings score of that row —
 * withdrawn rows included (they keep the points scored before the withdrawal:
 * S04-4, fixed). Returns the TRF text.
 */
export async function expectStandingsMatchTrf(
  driver: TournamentDriver,
  tid: string,
  label: string,
): Promise<string> {
  const players = await playerRows(driver, tid);
  const scores = await scoreById(driver, tid);
  expect(scores.size, `${label}: every player row is in the standings`).toBe(players.length);
  const trf = await driver.rawRequest("GET", `/api/tournaments/${tid}/export/trf`);
  expect(trf.status, `${label}: TRF ${JSON.stringify(trf.body).slice(0, 200)}`).toBe(200);
  const points = trfPointsByName(String(trf.body));
  expect(points.size, `${label}: one TRF 001 line per player row`).toBe(players.length);
  const fromTrf = Object.fromEntries(players.map((p) => [p.name, points.get(p.name)]));
  const fromStandings = Object.fromEntries(players.map((p) => [p.name, scores.get(p.id)]));
  expect(fromTrf, `${label}: TRF points = standings`).toEqual(fromStandings);
  return String(trf.body);
}

// ─── Audit / backups ──────────────────────────────────────────────────────

/** One audit entry (the fields read here). */
export interface AuditItem {
  type: string;
  payload: { meta?: Record<string, unknown> } | null;
  [key: string]: unknown;
}

/** Every audit entry of the tournament, oldest first (all pages). */
export async function auditItems(driver: TournamentDriver, tid: string, type?: string): Promise<AuditItem[]> {
  const out: AuditItem[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 50; page++) {
    const q: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/audit?limit=200${q}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const body = res.body as { items: AuditItem[]; nextCursor: string | null };
    out.push(...body.items);
    cursor = body.nextCursor;
    if (!cursor) break;
  }
  out.reverse();
  return type ? out.filter((i) => i.type === type) : out;
}

/** One row of `GET …/backups`. */
export interface BackupRow {
  id: string;
  trigger: string;
  roundNumber: number | null;
  createdAt: string;
}

/** `GET …/backups` (newest first), asserted 200. */
export async function backupRows(driver: TournamentDriver, tid: string): Promise<BackupRow[]> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/backups`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as BackupRow[];
}

/** The triggers of the backups taken since `before` (a `backupRows` answer), oldest first. */
export async function newBackups(driver: TournamentDriver, tid: string, before: readonly BackupRow[]): Promise<BackupRow[]> {
  const known = new Set(before.map((b) => b.id));
  return (await backupRows(driver, tid)).filter((b) => !known.has(b.id)).reverse();
}

// ─── Event surfaces ───────────────────────────────────────────────────────

/** The public event hub's summary line: sections and participants (German default locale). */
export async function hubSummary(driver: TournamentDriver, eventSlug: string): Promise<{ sections: number; players: number }> {
  const page = await driver.rawRequest("GET", `/public/events/${eventSlug}`);
  expect(page.status).toBe(200);
  const html = String(page.body);
  const m = html.match(/(\d+) Gruppen? · (\d+) Spieler/);
  expect(m, "event hub summary line").not.toBeNull();
  return { sections: Number(m![1]), players: Number(m![2]) };
}

/** `playerCount` per tournament id of the arbiter's event (`GET /api/events/{id}`). */
export async function eventPlayerCounts(driver: TournamentDriver, eventId: string): Promise<Record<string, number>> {
  const res = await driver.rawRequest("GET", `/api/events/${eventId}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const ts = (res.body as { tournaments: { id: string; playerCount: number }[] }).tournaments;
  return Object.fromEntries(ts.map((t) => [t.id, t.playerCount]));
}

/** The tournament ids the public event JSON lists. */
export async function publicEventTournamentIds(driver: TournamentDriver, eventSlug: string): Promise<string[]> {
  const res = await driver.rawRequest("GET", `/api/public/events/${eventSlug}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { tournaments: { id: string }[] }).tournaments.map((t) => t.id).sort();
}

// ─── Misc ─────────────────────────────────────────────────────────────────

/** A short JSON excerpt of a response for annotations. */
export function excerpt(res: RawResponse, n = 300): string {
  return `${res.status} ${JSON.stringify(res.body).slice(0, n)}`;
}
