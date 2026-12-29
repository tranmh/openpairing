/**
 * Helpers of `07-derived-knockout.spec.ts`: a knockout derived from the
 * Altbach WAM (the 23 group winners → a 32 bracket with 9 byes), its rounds
 * and matches, results by rating, and the bracket invariants checked after
 * every round.
 *
 * Everything goes through `driver.rawRequest` so `tracked(driver)` sees it.
 * Candidates for a shared helper later (e2e/helpers/knockout.ts): `KoRound`,
 * `matchesOf`, `postKo`, `favouriteWins`, `BracketModel`, `koSweep`.
 */
import { expect, test } from "@playwright/test";
import type { PairingData, RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import type { AltbachPlayer, AltbachTournament } from "../../../fixtures/altbach-2026/types";
import { postRound, type PostRoundOptions, type RawResponse, type BlockedBody } from "../../../helpers/blocks";
import { uniqueId } from "../../../helpers/unique-id";
import {
  loadAltbach,
  loadExpectations,
  overriddenBlocks,
  pid,
  keyOf,
  sweepProbes,
  type AltbachContext,
  type Probe,
} from "../../../helpers/altbach";

// ─── The field: the 23 WAM group winners ──────────────────────────────────

/** Points of `key` against `other` in the recorded WAM games (head-to-head). */
function headToHead(wam: AltbachTournament, key: string, other: string): number {
  let pts = 0;
  for (const r of wam.rounds) {
    for (const g of r.games) {
      if (g.white === key && g.black === other) {
        pts += g.result === "WHITE_WIN" || g.result === "WHITE_WIN_FORFEIT" ? 1 : g.result === "DRAW" ? 0.5 : 0;
      } else if (g.black === key && g.white === other) {
        pts += g.result === "BLACK_WIN" || g.result === "BLACK_WIN_FORFEIT" ? 1 : g.result === "DRAW" ? 0.5 : 0;
      }
    }
  }
  return pts;
}

/**
 * The winner of every WAM group (A..W): most points (expectations.json), then
 * the head-to-head game, then the higher DWZ. Three groups are level on
 * points at the top (C, F, I); the direct game decides each of them.
 */
export function groupWinners(): AltbachPlayer[] {
  const wam = loadAltbach("wam");
  const scores = loadExpectations().wam.scores;
  const out: AltbachPlayer[] = [];
  for (const group of wam.groups ?? []) {
    const members = wam.players.filter((p) => p.group === group);
    members.sort((a, b) => {
      const d = scores[b.key] - scores[a.key];
      if (d !== 0) return d;
      const h = headToHead(wam, b.key, a.key) - headToHead(wam, a.key, b.key);
      if (h !== 0) return h;
      return (b.dwz ?? 0) - (a.dwz ?? 0);
    });
    out.push(members[0]);
  }
  return out;
}

/** The knockout's national rating (DWZ, 0 unrated) per fixture key. */
export function ratingOf(p: Pick<AltbachPlayer, "dwz">): number {
  return p.dwz ?? 0;
}

/**
 * The seed order BY_RATING (DWZ descending; level ratings — the two unrated
 * winners — by starting rank, i.e. import order = group order).
 */
export function expectedSeedOrder(winners: readonly AltbachPlayer[]): string[] {
  return winners
    .map((p, i) => ({ key: p.key, r: ratingOf(p), i }))
    .sort((a, b) => b.r - a.r || a.i - b.i)
    .map((x) => x.key);
}

// ─── Creating the tournament ──────────────────────────────────────────────

export type BracketFormat = "SINGLE_ELIMINATION" | "DOUBLE_ELIMINATION";
export type GrandFinalMode = "SINGLE_FINAL" | "BRACKET_RESET";

/** Options of `createWinnersKnockout`. */
export interface KoOptions {
  bracketFormat?: BracketFormat;
  grandFinalMode?: GrandFinalMode;
  gamesPerMatch?: number;
  thirdPlaceMatch?: boolean;
  seedingMethod?: "BY_RATING" | "RANDOM" | "MANUAL";
  /** Further create-body fields (default: `unratedHandling: SORT_TO_END`, `koTiebreakPolicy: MANUAL`). */
  fields?: Record<string, unknown>;
  label?: string;
}

/** A derived knockout: the replay context plus the field's ratings. */
export interface KoCtx extends AltbachContext {
  opts: Required<Pick<KoOptions, "bracketFormat" | "gamesPerMatch" | "thirdPlaceMatch">> & KoOptions;
  winners: AltbachPlayer[];
  /** DWZ per player id. */
  rating: Map<string, number>;
  /** Fixture key per player id, also for players added later (late entrants). */
  label: string;
}

/**
 * Create a KNOCKOUT of the 23 group winners (players imported in group order,
 * so starting ranks are A..W, not the rating order) and return its context.
 * The fixture of the context is the WAM's, reduced to the winners, with no
 * recorded rounds (`syncFixtureRounds` mirrors the app's rounds for the sweep).
 */
export async function createWinnersKnockout(driver: TournamentDriver, opts: KoOptions = {}): Promise<KoCtx> {
  const winners = groupWinners();
  const wam = loadAltbach("wam");
  const label = opts.label ?? "KO";
  const builder = new TournamentBuilder()
    .withName(`Altbach group winners ${label} ${uniqueId()}`)
    .withRounds(5)
    .withDates(wam.date)
    .withLocation("Altbach")
    .withTimeControl(wam.timeControl)
    .knockout({
      bracketFormat: opts.bracketFormat ?? "SINGLE_ELIMINATION",
      seedingMethod: opts.seedingMethod ?? "BY_RATING",
      gamesPerMatch: opts.gamesPerMatch ?? 1,
      thirdPlaceMatch: opts.thirdPlaceMatch ?? false,
      grandFinalMode: opts.grandFinalMode,
    })
    .withPublicSlug();
  const body = {
    ...builder.build(),
    unratedHandling: "SORT_TO_END",
    koTiebreakPolicy: "MANUAL",
    ...opts.fields,
  };
  const created = await driver.rawRequest("POST", "/api/tournaments", body);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const t = created.body as { id: string; publicSlug: string };

  const players = winners.map((p) => ({
    name: p.name,
    ratingNational: p.dwz ?? 0,
    ratingInternational: p.elo ?? 0,
    ...(p.club ? { club: p.club } : {}),
    ...(p.federation ? { federation: p.federation } : {}),
    ...(p.birthYear ? { birthDate: String(p.birthYear) } : {}),
    ...(p.sex ? { sex: p.sex === "W" ? "F" : p.sex } : {}),
    email: `${p.personKey.toLowerCase()}@altbach.e2e-test.local`,
  }));
  const bulk = await driver.rawRequest("POST", `/api/tournaments/${t.id}/players/bulk`, { players });
  expect(bulk.status, JSON.stringify(bulk.body)).toBe(201);

  const listed = await driver.rawRequest("GET", `/api/tournaments/${t.id}/players`);
  const rows = listed.body as { id: string; name: string; startingRank: number }[];
  const byName = new Map(rows.map((r) => [r.name, r]));
  const playerIdByKey = new Map<string, string>();
  winners.forEach((p, i) => {
    const row = byName.get(p.name)!;
    expect(row, p.name).toBeDefined();
    expect(row.startingRank, `starting rank of ${p.key}`).toBe(i + 1);
    playerIdByKey.set(p.key, row.id);
  });
  const fixture: AltbachTournament = {
    ...wam,
    name: `Altbach group winners (${label})`,
    players: winners,
    rounds: [],
  };
  return {
    fixture,
    tournamentId: t.id,
    publicSlug: t.publicSlug,
    eventId: null,
    playerIdByKey,
    keyByPlayerId: new Map([...playerIdByKey].map(([k, v]) => [v, k])),
    acceptedBlocks: [],
    opts: {
      ...opts,
      bracketFormat: opts.bracketFormat ?? "SINGLE_ELIMINATION",
      gamesPerMatch: opts.gamesPerMatch ?? 1,
      thirdPlaceMatch: opts.thirdPlaceMatch ?? false,
    },
    winners,
    rating: new Map(winners.map((p) => [playerIdByKey.get(p.key)!, ratingOf(p)])),
    label,
  };
}

/** Register a player added later (late entrant) under `key`. */
export function registerPlayer(ctx: KoCtx, key: string, id: string, rating: number): void {
  ctx.playerIdByKey.set(key, id);
  ctx.keyByPlayerId.set(id, key);
  ctx.rating.set(id, rating);
}

// ─── Rounds and matches ───────────────────────────────────────────────────

/** A KO round as `GET …/rounds/{n}` answers it. */
export interface KoRound extends RoundData {
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  pairings: (PairingData & { koBracketSlot: number | null; koMatchNumber: number | null })[];
}

/** One match (bracket slot) of a round: game 1's white = a. */
export interface KoMatch {
  slot: number;
  a: string;
  b: string | null;
  games: KoRound["pairings"];
}

/** The matches of a round by slot (bye rows: b = null). */
export function matchesOf(round: KoRound): KoMatch[] {
  const bySlot = new Map<number, KoRound["pairings"]>();
  for (const p of round.pairings) {
    const slot = p.koBracketSlot ?? p.boardNumber;
    bySlot.set(slot, [...(bySlot.get(slot) ?? []), p]);
  }
  return [...bySlot.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([slot, games]) => {
      const sorted = [...games].sort((x, y) => (x.koMatchNumber ?? 1) - (y.koMatchNumber ?? 1));
      return { slot, a: sorted[0].whitePlayerId, b: sorted[0].blackPlayerId, games: sorted };
    });
}

/** Real matches only (two players). */
export function realMatches(round: KoRound): KoMatch[] {
  return matchesOf(round).filter((m) => m.b !== null);
}

/** `GET …/rounds/{n}`, asserted 200. */
export async function koRound(driver: TournamentDriver, ctx: AltbachContext, n: number): Promise<KoRound> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${ctx.tournamentId}/rounds/${n}`);
  expect(res.status, `round ${n}: ${JSON.stringify(res.body).slice(0, 300)}`).toBe(200);
  return res.body as KoRound;
}

/** Every round of the tournament (1…n), stopping at the first 404. */
export async function allRounds(driver: TournamentDriver, ctx: AltbachContext): Promise<KoRound[]> {
  const out: KoRound[] = [];
  for (let n = 1; n <= 60; n++) {
    const res = await driver.rawRequest("GET", `/api/tournaments/${ctx.tournamentId}/rounds/${n}`);
    if (res.status === 404) break;
    expect(res.status).toBe(200);
    out.push(res.body as KoRound);
  }
  return out;
}

/** The round numbers a 201 of the rounds POST created (an object or a list). */
export function createdRoundNumbers(res: RawResponse): number[] {
  const list = Array.isArray(res.body) ? res.body : [res.body];
  return (list as { roundNumber: number }[]).map((r) => r.roundNumber);
}

/**
 * `POST …/rounds` asserted 201, accepting the overridable blocks of `accept`
 * once (recorded in `ctx.acceptedBlocks`); returns the created round numbers.
 */
export async function postKo(
  driver: TournamentDriver,
  ctx: AltbachContext,
  opts: PostRoundOptions & { accept?: readonly string[] } = {},
): Promise<number[]> {
  const ack = [...(opts.ack ?? [])];
  const accept = opts.accept ?? ["PARTICIPANTS_NOT_SORTED"];
  for (let i = 0; i < 6; i++) {
    const res = await postRound(driver, ctx.tournamentId, { ...opts, ack });
    if (res.status === 409) {
      const block = (res.body as BlockedBody).block;
      if (block?.overridable && accept.includes(block.code) && !ack.includes(block.code)) {
        ack.push(block.code);
        ctx.acceptedBlocks.push(block.code);
        continue;
      }
    }
    expect(res.status, `POST rounds: ${JSON.stringify(res.body)}`).toBe(201);
    return createdRoundNumbers(res);
  }
  throw new Error("postKo: too many blocks");
}

/** `PATCH …/rounds/{n} { results }`, asserted 200 (skipped when empty). */
export async function enter(
  driver: TournamentDriver,
  ctx: AltbachContext,
  n: number,
  results: { pairingId: string; result: string }[],
): Promise<RawResponse | null> {
  if (results.length === 0) return null;
  const res = await driver.rawRequest("PATCH", `/api/tournaments/${ctx.tournamentId}/rounds/${n}`, { results });
  expect(res.status, `results R${n}: ${JSON.stringify(res.body)}`).toBe(200);
  return res;
}

/** The result of one game that makes `winner` win it. */
export function winFor(game: PairingData, winner: string, forfeit = false): { pairingId: string; result: string } {
  const white = game.whitePlayerId === winner;
  return { pairingId: game.id, result: white ? (forfeit ? "WHITE_WIN_FORFEIT" : "WHITE_WIN") : forfeit ? "BLACK_WIN_FORFEIT" : "BLACK_WIN" };
}

/** The favourite of a match: the higher DWZ; level ratings: the lower fixture key. */
export function favourite(ctx: KoCtx, m: { a: string; b: string | null }): string {
  if (m.b === null) return m.a;
  const ra = ctx.rating.get(m.a) ?? 0;
  const rb = ctx.rating.get(m.b) ?? 0;
  if (ra !== rb) return ra > rb ? m.a : m.b;
  return keyOf(ctx, m.a) < keyOf(ctx, m.b) ? m.a : m.b;
}

/** Options of `decide`. */
export interface DecideOptions {
  /** Winner per slot (player id); default the favourite. */
  winners?: Map<number, string>;
  /** Only these slots (default every open match). */
  slots?: number[];
  /** Enter only as many games as decide the match (best-of-3: 2 games). */
  onlyNeeded?: boolean;
}

/** Results for the open games of a round: the chosen (default: favourite) winner wins every game. */
export function decide(ctx: KoCtx, round: KoRound, opts: DecideOptions = {}): { pairingId: string; result: string }[] {
  const out: { pairingId: string; result: string }[] = [];
  const perMatch = round.koTiebreakStage ? (round.koTiebreakStage === "ARMAGEDDON" ? 1 : 2) : ctx.opts.gamesPerMatch;
  for (const m of realMatches(round)) {
    if (opts.slots && !opts.slots.includes(m.slot)) continue;
    const w = opts.winners?.get(m.slot) ?? favourite(ctx, m);
    const needed = opts.onlyNeeded ? Math.floor(perMatch / 2) + 1 : m.games.length;
    for (const g of m.games.slice(0, needed)) {
      if (g.result !== "NOT_PLAYED") continue;
      out.push(winFor(g, w));
    }
  }
  return out;
}

/** Play every open round (PAIRED / IN_PROGRESS) with `decide`. */
export async function playOpenRounds(driver: TournamentDriver, ctx: KoCtx, opts: DecideOptions = {}): Promise<number[]> {
  const played: number[] = [];
  for (const r of await allRounds(driver, ctx)) {
    if (r.status !== "PAIRED" && r.status !== "IN_PROGRESS") continue;
    await enter(driver, ctx, r.roundNumber, decide(ctx, r, opts));
    played.push(r.roundNumber);
  }
  return played;
}

/** The winner of a decided match (aggregate over its games; null when not decided). */
export function matchWinner(m: KoMatch): string | null {
  if (m.b === null) return m.a;
  let a = 0;
  let b = 0;
  for (const g of m.games) {
    const aWhite = g.whitePlayerId === m.a;
    const w = g.result === "WHITE_WIN" || g.result === "WHITE_WIN_FORFEIT" ? 1 : g.result === "DRAW" || g.result === "DRAW_FORFEIT" ? 0.5 : 0;
    const bl = g.result === "BLACK_WIN" || g.result === "BLACK_WIN_FORFEIT" ? 1 : g.result === "DRAW" || g.result === "DRAW_FORFEIT" ? 0.5 : 0;
    a += aWhite ? w : bl;
    b += aWhite ? bl : w;
  }
  if (a === b) return null;
  return a > b ? m.a : m.b;
}

// ─── Bracket invariants ───────────────────────────────────────────────────

/**
 * What the arbiter expects from a bracket, recomputed from the results the
 * spec entered: losses per player (1 eliminates in single, 2 in double
 * elimination), and per round the checks every round must pass.
 */
export class BracketModel {
  losses = new Map<string, number>();
  /** Round numbers already counted. */
  counted = new Set<number>();
  constructor(
    readonly ctx: KoCtx,
    readonly lossLimit: number,
  ) {}

  /** Players still in (fewer losses than the limit), from `ids`. */
  alive(ids: Iterable<string>): string[] {
    return [...ids].filter((id) => (this.losses.get(id) ?? 0) < this.lossLimit);
  }

  /**
   * The checks of a freshly generated round, before results: no player in two
   * matches, every match has at most `games` games and the same two players
   * in each, nobody already eliminated plays, winner-bracket rounds only
   * hold unbeaten players and loser-bracket rounds only once-beaten ones.
   */
  checkNewRound(round: KoRound, expectMatches?: number): void {
    const label = `${this.ctx.label} R${round.roundNumber} (${round.koBracketType}${round.koTiebreakStage ? ` ${round.koTiebreakStage}` : ""})`;
    const matches = matchesOf(round);
    const seen = new Map<string, number>();
    const perMatch = round.koTiebreakStage ? (round.koTiebreakStage === "ARMAGEDDON" ? 1 : 2) : this.ctx.opts.gamesPerMatch;
    for (const m of matches) {
      for (const id of [m.a, m.b].filter((x): x is string => x !== null)) {
        expect(seen.has(id) && seen.get(id) !== m.slot, `${label}: ${keyOf(this.ctx, id)} in two matches`).toBe(false);
        seen.set(id, m.slot);
      }
      if (m.b !== null) {
        expect(m.games.length, `${label} slot ${m.slot}: games per match`).toBeLessThanOrEqual(perMatch);
        for (const g of m.games) {
          expect([g.whitePlayerId, g.blackPlayerId].sort(), `${label} slot ${m.slot}: same pair in every game`).toEqual([m.a, m.b].sort());
        }
      }
    }
    if (expectMatches !== undefined) {
      expect(realMatches(round).length, `${label}: matches`).toBe(expectMatches);
    }
    for (const id of seen.keys()) {
      const l = this.losses.get(id) ?? 0;
      if (round.koBracketType === "THIRD_PLACE") {
        // The play-off for 3rd: the two beaten semi-finalists.
        expect(l, `${label}: ${keyOf(this.ctx, id)} in the third-place match with ${l} losses`).toBe(1);
        continue;
      }
      expect(l, `${label}: ${keyOf(this.ctx, id)} eliminated (${l} losses) but paired`).toBeLessThan(this.lossLimit);
      if (round.koBracketType === "WINNER" && !round.koTiebreakStage) {
        expect(l, `${label}: ${keyOf(this.ctx, id)} has lost but plays in the winner bracket`).toBe(0);
      }
      if (round.koBracketType === "LOSER" && !round.koTiebreakStage) {
        expect(l, `${label}: ${keyOf(this.ctx, id)} in the loser bracket with ${l} losses`).toBe(1);
      }
    }
  }

  /** Count the losses of a completed round (once; tiebreak rounds: through `resolved`). */
  record(round: KoRound, resolved: Map<number, string> = new Map()): void {
    if (this.counted.has(round.roundNumber)) return;
    if (round.koTiebreakStage) {
      this.counted.add(round.roundNumber);
      return;
    }
    for (const m of realMatches(round)) {
      const w = resolved.get(m.slot) ?? matchWinner(m);
      if (!w) continue;
      const loser = w === m.a ? m.b! : m.a;
      this.losses.set(loser, (this.losses.get(loser) ?? 0) + 1);
    }
    this.counted.add(round.roundNumber);
  }

  /** Count the loss of a match decided outside its round (tiebreak, arbiter pick). */
  recordLoss(loser: string): void {
    this.losses.set(loser, (this.losses.get(loser) ?? 0) + 1);
  }
}

/**
 * Single elimination, the round after `prev`: exactly the winners of `prev`
 * (bye rows included) in bracket order — slot 1's advancer against slot 2's,
 * 3 against 4, … (`knockout-individual.ts`: advancers sorted by slot).
 */
export function expectedNextPairs(prev: KoRound, resolved: Map<number, string> = new Map()): [string, string][] {
  const adv = matchesOf(prev).map((m) => ({ slot: m.slot, id: resolved.get(m.slot) ?? matchWinner(m) }));
  for (const a of adv) expect(a.id, `R${prev.roundNumber} slot ${a.slot} has no winner`).not.toBeNull();
  const ids = adv.sort((x, y) => x.slot - y.slot).map((a) => a.id!);
  const out: [string, string][] = [];
  for (let i = 0; i + 1 < ids.length; i += 2) out.push([ids[i], ids[i + 1]]);
  return out;
}

/** The unordered pairs of a round's real matches, sorted (for comparison). */
export function pairsOf(round: KoRound): string[] {
  return realMatches(round)
    .map((m) => [m.a, m.b!].sort().join("|"))
    .sort();
}

/** `pairsOf` for a list of pairs. */
export function pairSet(pairs: [string, string][]): string[] {
  return pairs.map((p) => [...p].sort().join("|")).sort();
}

// ─── Readiness / blocks ───────────────────────────────────────────────────

/** `GET …/rounds/next/readiness` (any shape), asserted 200. */
export async function readinessOf(driver: TournamentDriver, ctx: AltbachContext) {
  const res = await driver.rawRequest("GET", `/api/tournaments/${ctx.tournamentId}/rounds/next/readiness`);
  expect(res.status).toBe(200);
  return res.body as { ready: boolean; nextRoundNumber: number | null; blocks: BlockedBody[]; manual?: { ready: boolean } };
}

/**
 * The settings form's full body of the tournament as it is now, with `changes`
 * (a `PUT …/tournaments/{id}`). `publicSlug` is sent as the form does: a PUT
 * without it gives the tournament a new public URL (S07-5).
 */
export async function putSettings(driver: TournamentDriver, tid: string, changes: Record<string, unknown>): Promise<RawResponse> {
  const t = (await driver.rawRequest("GET", `/api/tournaments/${tid}`)).body as Record<string, unknown>;
  const keep = [
    "name", "type", "visibility", "timeControlType", "rounds", "sortingDisplay", "colorForHome",
    "pairingsAccordingTo", "ratedFide", "ratedNational", "pointsForBye", "pointsForRequestedBye",
    "koBracketFormat", "koGamesPerMatch", "koSeedingMethod", "koThirdPlaceMatch", "koTiebreakPolicy",
    "koGrandFinalMode", "chess960", "chess960Mode", "unratedHandling", "publicSlug",
  ];
  const body: Record<string, unknown> = {};
  for (const k of keep) if (t[k] !== null && t[k] !== undefined) body[k] = t[k];
  return driver.rawRequest("PUT", `/api/tournaments/${tid}`, { ...body, ...changes });
}

/** The tournament as `GET /api/tournaments/{id}` answers it. */
export async function tournamentOf(driver: TournamentDriver, tid: string): Promise<Record<string, unknown>> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}`);
  expect(res.status).toBe(200);
  return res.body as Record<string, unknown>;
}

// ─── Closing sweep (knockout) ─────────────────────────────────────────────

/**
 * Probes the generic sweep marks "ok" that a single-stage individual knockout
 * refuses by design — known: docs/plans/open-issues-after-refactoring.md A2
 * (player cards are refused for individual KNOCKOUT; the public
 * crosstable.json 404s for a bracket). They must still answer below 500. The
 * Excel standings, two-column standings and crosstable are built since F-B6
 * (ranked by the bracket), the progress table since F-C3 (the bracket's own),
 * and must answer 200. TRF16 is refused for knockouts (lt500 in `sweepProbes`).
 */
export const KO_REFUSED_BY_DESIGN = new Set([
  // Not offered for an individual knockout: 400 reportUnavailable.
  "excel player-cards",
  "report player-cards",
  // A bracket has no crosstable: the public crosstable.json answers 404 for a knockout.
  "public crosstable.json",
]);

function judge(probe: Probe, res: RawResponse): string | undefined {
  if (res.status >= 500) return `status ${res.status}`;
  if (probe.expect === "lt500") return undefined;
  if (res.status !== 200) return `status ${res.status}: ${JSON.stringify(res.body).slice(0, 200)}`;
  const type = res.headers["content-type"] ?? "";
  if (probe.kind === "json" && (typeof res.body !== "object" || res.body === null)) return `not JSON (${type})`;
  if (probe.kind === "xlsx" && !type.includes("spreadsheetml")) return `content-type ${type}`;
  if (probe.kind === "html" && (typeof res.body !== "string" || !res.body.includes("</html>"))) return "no HTML document";
  return undefined;
}

/**
 * The closing sweep of `helpers/altbach.ts` for a knockout: the same probes
 * (`sweepProbes`, with the app's rounds mirrored into the fixture), the
 * knockout's refusals by design relaxed to "< 500" (`KO_REFUSED_BY_DESIGN`),
 * plus the bracket surfaces (public bracket.json, kiosk ko-bracket snapshot).
 * Every BLOCK_OVERRIDDEN in `expectedOverrides` must be in the audit trail.
 */
export async function koSweep(
  driver: TournamentDriver,
  ctx: KoCtx,
  opts: { expectedOverrides?: string[] } = {},
): Promise<{ failures: string[]; refused: string[]; overrides: string[] }> {
  const rounds = await allRounds(driver, ctx);
  ctx.fixture.rounds = rounds.map((r) => ({ number: r.roundNumber, games: [], byes: [], absent: [] }));
  const p = `/api/public/tournaments/${ctx.publicSlug}`;
  const probes = sweepProbes(ctx, {
    extra: [
      { name: "public bracket.json", path: `${p}/bracket.json`, kind: "json", expect: "ok" },
      { name: "kiosk snapshot ko-bracket", path: `${p}/snapshot/ko-bracket`, kind: "json", expect: "ok" },
    ],
  }).map((pr) => (KO_REFUSED_BY_DESIGN.has(pr.name) ? { ...pr, expect: "lt500" as const } : pr));
  const failures: string[] = [];
  const refused: string[] = [];
  for (const probe of probes) {
    const res = await driver.rawRequest("GET", probe.path);
    const problem = judge(probe, res);
    if (problem) failures.push(`${probe.name} ${probe.path}: ${problem}`);
    if (KO_REFUSED_BY_DESIGN.has(probe.name) && res.status !== 200) refused.push(`${probe.name}: ${res.status}`);
  }
  const overrides = await overriddenBlocks(driver, ctx.tournamentId);
  await test.info().attach(`ko-sweep-${ctx.label}.json`, {
    body: JSON.stringify({ tournamentId: ctx.tournamentId, failures, refused, overrides }, null, 2),
    contentType: "application/json",
  });
  expect(failures, `${ctx.label}: closing sweep`).toEqual([]);
  for (const code of opts.expectedOverrides ?? []) {
    expect(overrides, `${ctx.label}: BLOCK_OVERRIDDEN ${code}`).toContain(code);
  }
  return { failures, refused, overrides };
}

export { pid, keyOf };
