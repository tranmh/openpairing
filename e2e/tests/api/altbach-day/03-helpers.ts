/**
 * Helpers of the Altbach-day scenarios 03 (WAM chaos) and 05 (conversions in
 * the middle of the day). Candidates for `e2e/helpers/altbach.ts` once the
 * scenarios settle: `resultsByPair`, `groupStandings`, `recordedScoresAfter`,
 * `roundsOf`, `convertType`, `auditEntries`, `metPairs`, `asSwissSweep`.
 */
import { expect } from "@playwright/test";
import type { PairingData, TournamentDriver } from "../../../drivers/tournament-driver";
import type { AltbachTournament } from "../../../fixtures/altbach-2026/types";
import { postRound, type PostRoundOptions, type RawResponse } from "../../../helpers/blocks";
import { seededRandom } from "../../../data/result-generators";
import {
  flipResult,
  getRound,
  keyOf,
  recordedGamesByPair,
  type AltbachContext,
  type StandingsRow,
  type Tracked,
} from "../../../helpers/altbach";

/** Unordered pair key of two ids / fixture keys (a bye pairs with "BYE"). */
export const pairKey = (a: string, b: string | null) => [a, b ?? "BYE"].sort().join("|");

/** `rawRequest` asserted to answer below 500 (the tracked driver logs it too). */
export async function call(driver: TournamentDriver, method: string, path: string, body?: unknown): Promise<RawResponse> {
  const res = await driver.rawRequest(method, path, body);
  expect(res.status, `${method} ${path}: ${JSON.stringify(res.body).slice(0, 400)}`).toBeLessThan(500);
  return res;
}

/** `rawRequest` asserted to answer `status`. */
export async function expectStatus(
  driver: TournamentDriver,
  status: number,
  method: string,
  path: string,
  body?: unknown,
): Promise<RawResponse> {
  const res = await driver.rawRequest(method, path, body);
  expect(res.status, `${method} ${path}: ${JSON.stringify(res.body).slice(0, 600)}`).toBe(status);
  return res;
}

/** What `resultsByPair` decided for the games of one round. */
export interface PairResults {
  results: { pairingId: string; result: string }[];
  /** App games with a recorded game of the same pair (any round). */
  recorded: number;
  /** Of `recorded`: colours reversed against the record. */
  flipped: number;
  /** App games without a recorded pair: seeded results. */
  seeded: number;
  /** Games skipped by `skip` (left open). */
  skipped: PairingData[];
}

/**
 * The results of the open games of round `n`: the recorded result of the same
 * pair wherever it was played (flipped when the colours are reversed), a
 * seeded result for a pair that never met in the record. `skip` leaves a game
 * open (returned in `skipped`).
 */
export async function resultsByPair(
  driver: TournamentDriver,
  ctx: AltbachContext,
  n: number,
  opts: { skip?: (whiteKey: string, blackKey: string) => boolean; seed?: number } = {},
): Promise<PairResults> {
  const round = await getRound(driver, ctx, n);
  const byPair = recordedGamesByPair(ctx.fixture);
  const out: PairResults = { results: [], recorded: 0, flipped: 0, seeded: 0, skipped: [] };
  const unmatched: PairingData[] = [];
  for (const p of round.pairings ?? []) {
    if (p.blackPlayerId === null || p.result !== "NOT_PLAYED") continue;
    const w = keyOf(ctx, p.whitePlayerId);
    const b = keyOf(ctx, p.blackPlayerId);
    if (opts.skip?.(w, b)) {
      out.skipped.push(p);
      continue;
    }
    const rec = byPair.get(pairKey(w, b))?.[0];
    if (!rec) {
      unmatched.push(p);
      continue;
    }
    const reversed = rec.white !== w;
    out.recorded++;
    if (reversed) out.flipped++;
    out.results.push({ pairingId: p.id, result: reversed ? flipResult(rec.result) : rec.result });
  }
  for (const r of seededRandom(unmatched, (opts.seed ?? 2026) * 100 + n)) {
    out.results.push(r);
    out.seeded++;
  }
  return out;
}

/** `resultsByPair` + one `PATCH …/rounds/{n} { results }` (asserted 200). */
export async function playByPair(
  driver: TournamentDriver,
  ctx: AltbachContext,
  n: number,
  opts: { skip?: (whiteKey: string, blackKey: string) => boolean; seed?: number } = {},
): Promise<PairResults> {
  const pr = await resultsByPair(driver, ctx, n, opts);
  if (pr.results.length > 0) {
    await expectStatus(driver, 200, "PATCH", `/api/tournaments/${ctx.tournamentId}/rounds/${n}`, { results: pr.results });
  }
  return pr;
}

/** Points of a result for white / black (forfeits as scored, double forfeit 0/0). */
export function points(result: string): [number, number] {
  switch (result) {
    case "WHITE_WIN":
    case "WHITE_WIN_FORFEIT":
      return [1, 0];
    case "BLACK_WIN":
    case "BLACK_WIN_FORFEIT":
      return [0, 1];
    case "DRAW":
    case "DRAW_FORFEIT":
      return [0.5, 0.5];
    default:
      return [0, 0];
  }
}

/** Points per fixture key from the recorded games of the given rounds. */
export function recordedScoresAfter(fixture: AltbachTournament, rounds: readonly number[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(fixture.players.map((p) => [p.key, 0]));
  for (const r of fixture.rounds) {
    if (!rounds.includes(r.number)) continue;
    for (const g of r.games) {
      const [w, b] = points(g.result);
      out[g.white] += w;
      out[g.black] += b;
    }
    for (const bye of r.byes) out[bye.player] += bye.result === "BYE" ? 1 : bye.result === "HALF_POINT_BYE" ? 0.5 : 0;
  }
  return out;
}

/** One WAM group of `GET …/standings`. */
export interface WamGroupStandings {
  groupName: string;
  playerCount: number;
  totalRounds: number;
  completedRounds: number;
  standings: { rows: (StandingsRow & { withdrawn?: boolean })[] };
}

/** The WAM groups of `GET …/standings`, by group letter. */
export async function groupStandings(driver: TournamentDriver, tid: string): Promise<Map<string, WamGroupStandings>> {
  const res = await expectStatus(driver, 200, "GET", `/api/tournaments/${tid}/standings`);
  const groups = (res.body as { groups?: WamGroupStandings[] }).groups;
  expect(groups, `standings of ${tid} are WAM groups`).toBeDefined();
  return new Map(groups!.map((g) => [g.groupName, g]));
}

/** Score per fixture key of every group row. */
export function groupScores(ctx: AltbachContext, groups: Map<string, WamGroupStandings>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const g of groups.values()) for (const r of g.standings.rows) out[keyOf(ctx, r.playerId)] = r.score;
  return out;
}

/** A round of `GET /api/tournaments/{id}` → `roundsList`. */
export interface RoundRow {
  roundNumber: number;
  status: string;
  pairingSystem?: string | null;
  wamPhase?: string | null;
  [key: string]: unknown;
}

/** The started (non-PENDING) rounds of the tournament, ascending. */
export async function roundsOf(driver: TournamentDriver, tid: string): Promise<RoundRow[]> {
  const res = await expectStatus(driver, 200, "GET", `/api/tournaments/${tid}`);
  return ((res.body as { roundsList: RoundRow[] }).roundsList ?? [])
    .filter((r) => r.status !== "PENDING")
    .sort((a, b) => a.roundNumber - b.roundNumber);
}

/** The tournament as `GET /api/tournaments/{id}` answers it. */
export async function tournamentOf(driver: TournamentDriver, tid: string): Promise<Record<string, unknown> & {
  type: string;
  status: string;
  rounds: number;
  fideMode?: string;
}> {
  const res = await expectStatus(driver, 200, "GET", `/api/tournaments/${tid}`);
  return res.body as never;
}

/** `PUT /api/tournaments/{id} { action: "convertType", … }`; not asserted. */
export function convertType(
  driver: TournamentDriver,
  tid: string,
  body: { targetType: string; totalRounds?: number; cutSize?: number; acknowledge?: string[]; [k: string]: unknown },
): Promise<RawResponse> {
  return driver.rawRequest("PUT", `/api/tournaments/${tid}`, { action: "convertType", ...body });
}

/** One audit entry (`GET …/audit`). */
export interface AuditEntry {
  type: string;
  payload: { meta?: Record<string, unknown>; before?: unknown; after?: unknown; [k: string]: unknown } | null;
  [key: string]: unknown;
}

/** The newest 200 audit entries of the tournament, newest first. */
export async function auditEntries(driver: TournamentDriver, tid: string): Promise<AuditEntry[]> {
  const res = await expectStatus(driver, 200, "GET", `/api/tournaments/${tid}/audit?limit=200`);
  return (res.body as { items: AuditEntry[] }).items;
}

/** Pairs (by player id) that met over the board in the given rounds. */
export async function metPairs(driver: TournamentDriver, ctx: AltbachContext, rounds: readonly number[]): Promise<Set<string>> {
  const met = new Set<string>();
  for (const n of rounds) {
    for (const p of (await getRound(driver, ctx, n)).pairings ?? []) {
      if (p.blackPlayerId) met.add(pairKey(p.whitePlayerId, p.blackPlayerId));
    }
  }
  return met;
}

/** The games (not byes) of a round as unordered id pairs. */
export function gamePairs(pairings: readonly PairingData[]): string[] {
  return pairings.filter((p) => p.blackPlayerId).map((p) => pairKey(p.whitePlayerId, p.blackPlayerId));
}

/** Every player id paired (as white, black or bye) in the pairings. */
export function pairedIds(pairings: readonly PairingData[]): string[] {
  return pairings.flatMap((p) => [p.whitePlayerId, ...(p.blackPlayerId ? [p.blackPlayerId] : [])]);
}

/**
 * The context with the fixture's type set to SWISS — for `closingSweep` of a
 * tournament converted to Swiss: the TRF export is then expected 200 and
 * well-formed (one `001` line per player).
 */
export function asSwissSweep(ctx: AltbachContext, roundCount?: number): AltbachContext {
  const rounds = roundCount
    ? Array.from({ length: roundCount }, (_, i) => ({ number: i + 1, games: [], byes: [], absent: [] }))
    : ctx.fixture.rounds;
  return { ...ctx, fixture: { ...ctx.fixture, type: "SWISS", rounds } };
}

/**
 * `POST …/rounds` of a schedule that is written in one transaction (the
 * 92-player WAM: 138 pairings; a 15-player round robin: 105). Once S03-6
 * (altbach-day FINDING-19): on a loaded server the transaction outlived
 * Prisma's 5 s default (P2028, a bare 500) and this helper clicked again.
 * Fixed — the rows are written in batches under an explicit limit
 * (src/lib/tx-policy.ts) — so it posts once; any 500 fails the scenario.
 */
export function generateSchedule(t: Tracked, tid: string, opts: PostRoundOptions = {}): Promise<RawResponse> {
  return postRound(t.driver, tid, opts);
}

/** No request of the tracked driver answered ≥ 500 (S03-6 fixed: none tolerated). */
export function expectNoServerErrors(t: Tracked): void {
  expect(t.serverErrors(), "requests answered ≥ 500").toEqual([]);
}

/** `extra` probes of `closingSweep` for the rounds after the fixture's own. */
export function roundProbes(tid: string, from: number, to: number) {
  const out = [];
  for (let n = from; n <= to; n++) {
    out.push({ name: `round ${n}`, path: `/api/tournaments/${tid}/rounds/${n}`, kind: "json" as const, expect: "ok" as const });
  }
  return out;
}
