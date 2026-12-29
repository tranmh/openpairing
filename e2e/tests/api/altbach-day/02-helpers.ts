/**
 * Helpers of the Altbach-day chaos scenarios (02-swiss-chaos, 09-concurrency).
 *
 * The shared replay helper (e2e/helpers/altbach.ts) follows the fixture: its
 * surface check and closing sweep walk the fixture's recorded rounds and its
 * starting order. A chaos day has a different shape — late entrants, rounds
 * deleted and paired again, a resorted or drawn starting order, an extra
 * round — so these helpers read everything from the app instead:
 *
 * - `createAltbachField`: the fixture's players, optionally imported in a
 *   scrambled order (an unsorted start), returning the usual `AltbachContext`.
 * - `startedRounds` / `roundRows`: the rounds as the app has them.
 * - `pointsFromRows`: every player's points summed from the completed rounds' rows.
 * - `expectRoundSane`: the per-round invariants (nobody twice, every active
 *   player once, no withdrawn player, no rematch, no avoidable second bye).
 * - `surfacePoints` / `expectSurfacesAgree`: one player's points on every
 *   surface (standings, public JSON, kiosk, crosstable, TRF by starting rank,
 *   the round rows) — they must agree.
 * - `syncSweepRounds`: make `closingSweep` probe the rounds that exist.
 * - `playOpenGames`: seeded results for every open game of a round.
 *
 * Candidates for promotion to e2e/helpers/altbach.ts: `pointsFromRows`,
 * `surfacePoints` (a fixture-independent `surfaceScores`), `expectRoundSane`,
 * `syncSweepRounds`.
 */
import { expect } from "@playwright/test";
import type { PairingData, PlayerData, RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { seededRandom } from "../../../data/result-generators";
import type { AltbachTournament } from "../../../fixtures/altbach-2026/types";
import { uniqueId } from "../../../helpers/unique-id";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { keyOf, toPlayers, trfPoints, type AltbachContext } from "../../../helpers/altbach";

// ─── Field ────────────────────────────────────────────────────────────────

/** Options of `createAltbachField`. */
export interface FieldOptions {
  /** Import order: the fixture's (default) or reversed (an unsorted list). */
  order?: "fixture" | "reversed";
  /** Further create-body fields (e.g. `unratedHandling`). */
  fields?: Record<string, unknown>;
  /** Rounds planned (default: the fixture's). */
  rounds?: number;
  /** Create through this driver instead (e.g. the owner of a collaboration). */
  name?: string;
}

/**
 * Create a SWISS tournament with the fixture's players. With `order:
 * "reversed"` the bulk import numbers them in reverse, so the starting list
 * is not in the rating (here: name) order. Returns the context with every
 * fixture key mapped to the app's player id.
 */
export async function createAltbachField(
  driver: TournamentDriver,
  fixture: AltbachTournament,
  opts: FieldOptions = {},
): Promise<AltbachContext> {
  const body = {
    ...new TournamentBuilder()
      .swiss()
      .withName(opts.name ?? `${fixture.name} chaos ${uniqueId()}`)
      .withRounds(opts.rounds ?? fixture.roundCount)
      .withDates(fixture.date)
      .withLocation("Altbach")
      .withTimeControl(fixture.timeControl)
      .build(),
    ...(fixture.id.startsWith("ssgt") ? { isSchoolTournament: true } : {}),
    ...opts.fields,
  };
  const created = await driver.rawRequest("POST", "/api/tournaments", body);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const t = created.body as { id: string; publicSlug: string };
  const players = toPlayers(fixture);
  if (opts.order === "reversed") players.reverse();
  const bulk = await driver.rawRequest("POST", `/api/tournaments/${t.id}/players/bulk`, { players });
  expect(bulk.status, JSON.stringify(bulk.body)).toBe(201);
  const rows = await listPlayers(driver, t.id);
  const byName = new Map(rows.map((r) => [r.name, r.id]));
  const playerIdByKey = new Map(fixture.players.map((p) => [p.key, byName.get(p.name)!]));
  for (const [k, v] of playerIdByKey) expect(v, `${fixture.id}: ${k} imported`).toBeTruthy();
  return {
    fixture,
    tournamentId: t.id,
    publicSlug: t.publicSlug,
    eventId: null,
    playerIdByKey,
    keyByPlayerId: new Map([...playerIdByKey].map(([k, v]) => [v, k])),
    acceptedBlocks: [],
  };
}

/** Register a player added later (a late entrant) under `key` in the context. */
export function remember(ctx: AltbachContext, key: string, id: string): void {
  ctx.playerIdByKey.set(key, id);
  ctx.keyByPlayerId.set(id, key);
}

/** Forget a deleted player. */
export function forget(ctx: AltbachContext, key: string): void {
  const id = ctx.playerIdByKey.get(key);
  ctx.playerIdByKey.delete(key);
  if (id) ctx.keyByPlayerId.delete(id);
}

/** `GET …/players`, asserted 200. */
export async function listPlayers(driver: TournamentDriver, tid: string): Promise<PlayerData[]> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/players`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as PlayerData[];
}

/** Keys of the active players. */
export async function activeKeys(driver: TournamentDriver, ctx: AltbachContext): Promise<string[]> {
  return (await listPlayers(driver, ctx.tournamentId))
    .filter((p) => p.active !== false)
    .map((p) => keyOf(ctx, p.id))
    .sort();
}

/** `GET …/api/tournaments/{id}`: status, planned rounds and the round list. */
export async function tournamentState(
  driver: TournamentDriver,
  tid: string,
): Promise<{ status: string; rounds: number; roundsList: { roundNumber: number; status: string }[] }> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const t = res.body as { status: string; rounds: number; roundsList?: { roundNumber: number; status: string }[] };
  return { status: t.status, rounds: t.rounds, roundsList: (t.roundsList ?? []).filter((r) => r.status !== "PENDING") };
}

/**
 * The settings PUT (`PUT /api/tournaments/{id}`, full schema): the current
 * tournament merged with `changes`, nulls dropped — like the driver's
 * `updateTournament`, but through `rawRequest` and not asserted.
 */
export async function putSettings(driver: TournamentDriver, tid: string, changes: Record<string, unknown>) {
  const current = (await driver.rawRequest("GET", `/api/tournaments/${tid}`)).body as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...current, ...changes };
  for (const key of Object.keys(merged)) if (merged[key] === null) delete merged[key];
  return driver.rawRequest("PUT", `/api/tournaments/${tid}`, merged);
}

// ─── Rounds ───────────────────────────────────────────────────────────────

/** Every started round with its rows, ascending. */
export async function startedRounds(driver: TournamentDriver, tid: string): Promise<RoundData[]> {
  const { roundsList } = await tournamentState(driver, tid);
  const out: RoundData[] = [];
  for (const r of roundsList) out.push(await roundRows(driver, tid, r.roundNumber));
  return out;
}

/** `GET …/rounds/{n}`, asserted 200. */
export async function roundRows(driver: TournamentDriver, tid: string, n: number): Promise<RoundData> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/rounds/${n}`);
  expect(res.status, `round ${n}: ${JSON.stringify(res.body).slice(0, 300)}`).toBe(200);
  return res.body as RoundData;
}

/** The real games (both players) of a round. */
export function gamesOf(round: RoundData): PairingData[] {
  return (round.pairings ?? []).filter((p) => p.blackPlayerId !== null);
}

/** The rows without an opponent (byes of every kind). */
export function byeRowsOf(round: RoundData): PairingData[] {
  return (round.pairings ?? []).filter((p) => p.blackPlayerId === null);
}

/** The player ids seated in a round (games and byes). */
export function seated(round: RoundData): string[] {
  return (round.pairings ?? []).flatMap((p) => [p.whitePlayerId, ...(p.blackPlayerId ? [p.blackPlayerId] : [])]);
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Results of a game not played over the board. */
export const FORFEITS = new Set(["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"]);

/** Seeded results (white / black win / draw) for every open game of round `n`; returns what was entered. */
export async function playOpenGames(
  driver: TournamentDriver,
  tid: string,
  n: number,
  seed: number,
): Promise<{ pairingId: string; result: string }[]> {
  const round = await roundRows(driver, tid, n);
  const open = gamesOf(round).filter((p) => p.result === "NOT_PLAYED");
  const results = seededRandom(open, seed);
  if (results.length > 0) {
    const res = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${n}`, { results });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
  return results;
}

// ─── Invariants ───────────────────────────────────────────────────────────

/** What `expectRoundSane` knows beyond the rows. */
export interface SanityOptions {
  /** The player ids that must be seated exactly once (default: no check of who). */
  mustSeat?: readonly string[];
  /** Player ids that must not be seated (withdrawn, announced byes, late entrants of an open round). */
  mustNotSeat?: readonly string[];
  /** Engine round: no pair of earlier rounds meets again; no avoidable second pairing-allocated bye. */
  engine?: boolean;
  /** Rows that are not pairing-allocated byes (late-entry missed rounds), by player id. */
  notPab?: ReadonlySet<string>;
}

/**
 * The invariants of one round among the rounds before it:
 * - nobody is seated twice;
 * - `mustSeat` exactly once, `mustNotSeat` never;
 * - engine rounds: no rematch of any earlier game, and nobody receives a
 *   second pairing-allocated bye while a player without one is in the round.
 */
export function expectRoundSane(
  ctx: AltbachContext,
  rounds: readonly RoundData[],
  n: number,
  opts: SanityOptions = {},
): void {
  const round = rounds.find((r) => r.roundNumber === n)!;
  expect(round, `round ${n} exists`).toBeDefined();
  const label = (id: string) => keyOf(ctx, id);
  const ids = seated(round);
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i).map(label);
  expect(dupes, `R${n}: players seated twice`).toEqual([]);
  if (opts.mustSeat) {
    const missing = opts.mustSeat.filter((id) => !ids.includes(id)).map(label);
    expect(missing, `R${n}: active players not seated`).toEqual([]);
  }
  if (opts.mustNotSeat) {
    const wrong = opts.mustNotSeat.filter((id) => ids.includes(id)).map(label);
    expect(wrong, `R${n}: players seated who must not be`).toEqual([]);
  }
  if (!opts.engine) return;
  const before = rounds.filter((r) => r.roundNumber < n);
  // A game lost by forfeit was not played: FIDE C.04 lets the pair meet again.
  const met = new Set(
    before.flatMap((r) =>
      gamesOf(r)
        .filter((g) => !FORFEITS.has(g.result))
        .map((g) => pairKey(g.whitePlayerId, g.blackPlayerId!)),
    ),
  );
  const rematches = gamesOf(round)
    .filter((g) => met.has(pairKey(g.whitePlayerId, g.blackPlayerId!)))
    .map((g) => `${label(g.whitePlayerId)}-${label(g.blackPlayerId!)}`);
  expect(rematches, `R${n}: rematches`).toEqual([]);
  const pabCount = new Map<string, number>();
  for (const r of before) {
    for (const b of byeRowsOf(r)) {
      if (b.result !== "BYE" || opts.notPab?.has(`${r.roundNumber}:${b.whitePlayerId}`)) continue;
      pabCount.set(b.whitePlayerId, (pabCount.get(b.whitePlayerId) ?? 0) + 1);
    }
  }
  const pabs = byeRowsOf(round).filter((b) => b.result === "BYE" && !opts.notPab?.has(`${n}:${b.whitePlayerId}`));
  for (const b of pabs) {
    if ((pabCount.get(b.whitePlayerId) ?? 0) === 0) continue;
    const withoutBye = ids.filter((id) => (pabCount.get(id) ?? 0) === 0).map(label);
    expect(withoutBye, `R${n}: ${label(b.whitePlayerId)} gets a second bye although these had none`).toEqual([]);
  }
}

// ─── Points ───────────────────────────────────────────────────────────────

const WHITE: Record<string, number> = {
  WHITE_WIN: 1,
  BLACK_WIN: 0,
  DRAW: 0.5,
  WHITE_WIN_FORFEIT: 1,
  BLACK_WIN_FORFEIT: 0,
  DOUBLE_FORFEIT: 0,
  DRAW_FORFEIT: 0.5,
  NOT_PLAYED: 0,
};
const BLACK: Record<string, number> = {
  WHITE_WIN: 0,
  BLACK_WIN: 1,
  DRAW: 0.5,
  WHITE_WIN_FORFEIT: 0,
  BLACK_WIN_FORFEIT: 1,
  DOUBLE_FORFEIT: 0,
  DRAW_FORFEIT: 0.5,
  NOT_PLAYED: 0,
};
const BYE: Record<string, number> = { BYE: 1, HALF_POINT_BYE: 0.5, ZERO_POINT_BYE: 0, NOT_PLAYED: 0 };

/**
 * Every player's points summed from the rows of the COMPLETED rounds (1 / ½ /
 * 0, byes by kind) — the standings count a round once it is completed (the
 * results of a round under way and the bye of a paired round wait).
 */
export function pointsFromRows(rounds: readonly RoundData[], playerIds: readonly string[]): Map<string, number> {
  const out = new Map(playerIds.map((id) => [id, 0]));
  const add = (id: string, pts: number | undefined) => out.set(id, (out.get(id) ?? 0) + (pts ?? NaN));
  for (const r of rounds) {
    if (r.status !== "COMPLETED") continue;
    for (const p of r.pairings ?? []) {
      if (p.blackPlayerId === null) {
        add(p.whitePlayerId, BYE[p.result]);
      } else {
        add(p.whitePlayerId, WHITE[p.result]);
        add(p.blackPlayerId, BLACK[p.result]);
      }
    }
  }
  return out;
}

const CELL_POINTS: Record<string, number> = { "1": 1, "½": 0.5, "0": 0, "+": 1, "-": 0, "½ff": 0.5 };

type ScoreRow = { playerId: string; score: number };

function payloadRows(data: { rows?: ScoreRow[]; groups?: { rows?: ScoreRow[] }[] }): ScoreRow[] {
  if (data.groups) return data.groups.flatMap((g) => g.rows ?? []);
  return data.rows ?? [];
}

/**
 * Every player's points (by fixture key) on every surface: the round rows,
 * the arbiter standings, the public standings.json, the kiosk snapshot, the
 * public crosstable.json total, its cells plus the bye rows, and the TRF
 * (by the app's starting rank). All read from the app — the field may have
 * changed since the fixture.
 */
export async function surfacePoints(
  driver: TournamentDriver,
  ctx: AltbachContext,
): Promise<Record<string, Record<string, number>>> {
  const players = await listPlayers(driver, ctx.tournamentId);
  const rounds = await startedRounds(driver, ctx.tournamentId);
  const byKey = (rows: ScoreRow[]) => Object.fromEntries(rows.map((r) => [keyOf(ctx, r.playerId), r.score]));
  const get = async (path: string) => {
    const res = await driver.rawRequest("GET", path);
    expect(res.status, `${path}: ${JSON.stringify(res.body).slice(0, 300)}`).toBe(200);
    return res.body;
  };
  const p = `/api/public/tournaments/${ctx.publicSlug}`;
  const out: Record<string, Record<string, number>> = {};
  const rowPoints = pointsFromRows(rounds, players.map((x) => x.id));
  out["round rows"] = Object.fromEntries([...rowPoints].map(([id, pts]) => [keyOf(ctx, id), pts]));
  const standings = (await get(`/api/tournaments/${ctx.tournamentId}/standings`)) as { rows: ScoreRow[] };
  out["standings"] = byKey(standings.rows);
  out["public standings.json"] = byKey(payloadRows(((await get(`${p}/standings.json`)) as { data: never }).data));
  out["kiosk snapshot standings"] = byKey(payloadRows((await get(`${p}/snapshot/standings`)) as never));
  const cross = ((await get(`${p}/crosstable.json`)) as {
    data: { rows: { playerId: string; score: number; cells: ({ results: { score: string }[] } | null)[] }[] };
  }).data.rows;
  out["public crosstable.json"] = byKey(cross);
  const byes = new Map<string, number>();
  for (const r of rounds) {
    if (r.status !== "COMPLETED") continue;
    for (const b of byeRowsOf(r)) byes.set(b.whitePlayerId, (byes.get(b.whitePlayerId) ?? 0) + (BYE[b.result] ?? NaN));
  }
  out["crosstable cells + byes"] = Object.fromEntries(
    cross.map((row) => [
      keyOf(ctx, row.playerId),
      row.cells.flatMap((c) => c?.results ?? []).reduce((s, x) => s + (CELL_POINTS[x.score] ?? NaN), 0) +
        (byes.get(row.playerId) ?? 0),
    ]),
  );
  const trf = await driver.rawRequest("GET", `/api/tournaments/${ctx.tournamentId}/export/trf`);
  expect(trf.status).toBe(200);
  const trfByRank = trfPoints(String(trf.body));
  out["trf"] = Object.fromEntries(players.map((pl) => [keyOf(ctx, pl.id), trfByRank.get(pl.startingRank) ?? NaN]));
  return out;
}

/** Every surface shows the round rows' points (soft: every disagreeing surface is listed). */
export async function expectSurfacesAgree(driver: TournamentDriver, ctx: AltbachContext, label: string): Promise<void> {
  const surfaces = await surfacePoints(driver, ctx);
  const truth = surfaces["round rows"];
  for (const [surface, scores] of Object.entries(surfaces)) {
    expect.soft(scores, `${label}: ${surface} vs the round rows`).toEqual(truth);
  }
}

// ─── Closing sweep ────────────────────────────────────────────────────────

/**
 * `closingSweep` probes `ctx.fixture.rounds` and counts TRF lines against
 * `ctx.playerIdByKey`: point both at what the app holds now.
 */
export async function syncSweepRounds(driver: TournamentDriver, ctx: AltbachContext): Promise<void> {
  const { roundsList } = await tournamentState(driver, ctx.tournamentId);
  ctx.fixture.rounds = roundsList.map((r) => ({ number: r.roundNumber, games: [], byes: [], absent: [] }));
  const ids = new Set((await listPlayers(driver, ctx.tournamentId)).map((p) => p.id));
  for (const [key, id] of [...ctx.playerIdByKey]) if (!ids.has(id)) forget(ctx, key);
}
