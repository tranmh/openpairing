/**
 * Helpers of `06-derived-teams.spec.ts`: a team event derived from the real
 * Altbach rosters (e2e/fixtures/altbach-2026). Altbach ran no team event, so
 * the teams are the real clubs / schools of the day (the `club` field of every
 * fixture), deduplicated by person, with an uneven field: clubs with reserves,
 * clubs with exactly four players, clubs short of one or two boards, a club of
 * a single player.
 *
 * Every request goes through `driver.rawRequest`, so `tracked(driver)` sees it.
 *
 * Candidates for a shared helper (`e2e/helpers/teams.ts`): `teamPool`,
 * `createDerivedTeamTournament`, `teamRound`, `ratingBoardResults`,
 * `expectRoundInvariants`, `expectedTeamTable`, `teamSurfaceTables`.
 */
import ExcelJS from "exceljs";
import { expect, type APIRequestContext } from "@playwright/test";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import type { AltbachGameResult, AltbachTournamentId } from "../../../fixtures/altbach-2026/types";
import { TournamentBuilder } from "../../../data/tournament-builder";
import {
  ALTBACH_IDS,
  flipResult,
  loadAltbach,
  overriddenBlocks,
  personEmail,
  sweepProbes,
  type AltbachContext,
} from "../../../helpers/altbach";
import type { BlockedBody, RawResponse } from "../../../helpers/blocks";
import { uniqueId } from "../../../helpers/unique-id";

// ─── The derived team field ───────────────────────────────────────────────

/** One person of the Altbach day (deduplicated over the six tournaments). */
export interface PoolPerson {
  personKey: string;
  /** The fixture key of the first tournament the person played ("A017"). */
  key: string;
  name: string;
  dwz: number | null;
  elo: number | null;
  club: string | null;
  birthYear: number | null;
  sex: "M" | "W" | null;
  tournaments: AltbachTournamentId[];
}

/** A game two persons really played at Altbach (colours as recorded). */
export interface RealGame {
  white: string;
  black: string;
  result: AltbachGameResult;
  tournament: AltbachTournamentId;
  round: number;
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

let poolCache: { persons: Map<string, PoolPerson>; games: Map<string, RealGame> } | null = null;

/** Every person of the day by person key, and every real game by unordered pair of person keys. */
export function teamPool(): { persons: Map<string, PoolPerson>; games: Map<string, RealGame> } {
  if (poolCache) return poolCache;
  const persons = new Map<string, PoolPerson>();
  const games = new Map<string, RealGame>();
  for (const id of ALTBACH_IDS) {
    const f = loadAltbach(id);
    const personOf = new Map(f.players.map((p) => [p.key, p.personKey]));
    for (const p of f.players) {
      const known = persons.get(p.personKey);
      if (known) {
        known.tournaments.push(id);
        continue;
      }
      persons.set(p.personKey, {
        personKey: p.personKey,
        key: p.key,
        name: p.name,
        dwz: p.dwz,
        elo: p.elo,
        club: p.club,
        birthYear: p.birthYear,
        sex: p.sex,
        tournaments: [id],
      });
    }
    for (const r of f.rounds) {
      for (const g of r.games) {
        const w = personOf.get(g.white)!;
        const b = personOf.get(g.black)!;
        const k = pairKey(w, b);
        if (!games.has(k)) games.set(k, { white: w, black: b, result: g.result, tournament: id, round: r.number });
      }
    }
  }
  poolCache = { persons, games };
  return poolCache;
}

/** One derived team: a real club, the persons who play for it in board order. */
export interface TeamPlan {
  /** Stable handle used by the spec ("C06"). */
  handle: string;
  name: string;
  shortName: string;
  club: string;
  /** Person keys in board order (board 1 first). */
  members: string[];
  /** What the arbiter would say about the roster. */
  note: string;
}

/** Board count of every derived team tournament. */
export const BOARDS = 4;

/**
 * The persons of a club, strongest first (DWZ, then Elo; unrated last, by key):
 * the order a team captain hands in.
 */
export function clubRoster(club: string): PoolPerson[] {
  const rating = (p: PoolPerson) => p.dwz ?? p.elo ?? 0;
  return [...teamPool().persons.values()]
    .filter((p) => p.club === club)
    .sort((a, b) => rating(b) - rating(a) || a.personKey.localeCompare(b.personKey));
}

function plan(handle: string, club: string, take: number, note: string): TeamPlan {
  const roster = clubRoster(club);
  if (roster.length < take) throw new Error(`${club} has ${roster.length} persons, ${take} wanted`);
  return {
    handle,
    name: `SG ${club.replace("Club ", "Altbach-")}`,
    shortName: handle,
    club,
    members: roster.slice(0, take).map((p) => p.personKey),
    note,
  };
}

/**
 * The seven teams that start (odd: one team bye per round in Swiss / round
 * robin), in the order they register. Club 06 is the strongest WAM club (ten
 * players, six sent: two reserves); Club 40 brings WAM, U12 and school
 * players (five: one reserve); Club 13 and Club 23 send exactly four; Club 24
 * has three (short one board); Club 63 is the SSGT grade 1-2 school with two
 * children (short two boards); Club 50 is a single U10 girl (short three).
 */
export function startingTeams(): TeamPlan[] {
  return [
    plan("C06", "Club 06", 6, "two reserves"),
    plan("C40", "Club 40", 5, "one reserve"),
    plan("C13", "Club 13", 4, "exactly four"),
    plan("C23", "Club 23", 4, "exactly four"),
    plan("C24", "Club 24", 3, "short one board"),
    plan("C63", "Club 63", 2, "short two boards"),
    plan("C50", "Club 50", 1, "a single player"),
  ];
}

/** The team that arrives after the start: Club 18 (WAM + U08 + U10 players), four of its five. */
export function lateTeam(): TeamPlan {
  return plan("C18", "Club 18", 4, "arrives late");
}

/**
 * The fourth player of Club 24 who arrives mid-event (the U08 / U10 children
 * of the club; the strongest one not yet on the roster).
 */
export function lateClub24Player(): string {
  const taken = new Set(plan("C24", "Club 24", 3, "").members);
  const next = clubRoster("Club 24").find((p) => !taken.has(p.personKey));
  if (!next) throw new Error("Club 24 has no fourth person");
  return next.personKey;
}

/** The `players/bulk` row of a pool person (the same shape `toPlayers` builds). */
export function poolPlayerRow(personKey: string): Record<string, unknown> {
  const p = teamPool().persons.get(personKey);
  if (!p) throw new Error(`no person ${personKey}`);
  const row: Record<string, unknown> = {
    name: p.name,
    ratingNational: p.dwz ?? 0,
    ratingInternational: p.elo ?? 0,
    email: personEmail(p),
  };
  if (p.club) row.club = p.club;
  if (p.birthYear) row.birthDate = String(p.birthYear);
  if (p.sex) row.sex = p.sex === "W" ? "F" : p.sex;
  return row;
}

// ─── Tournament context ───────────────────────────────────────────────────

export type TeamType = "SWISS_TEAM" | "RR_TEAM" | "KNOCKOUT_TEAM";

/** One derived team tournament as the spec drives it. */
export interface TeamCtx {
  type: TeamType;
  tid: string;
  publicSlug: string;
  /** Team id by plan handle and back. */
  teamId: Map<string, string>;
  handleOf: Map<string, string>;
  /** Player id by person key and back. */
  playerId: Map<string, string>;
  personOf: Map<string, string>;
  /** Block codes accepted on the way (for the closing sweep's audit check). */
  accepted: string[];
}

/** Options of `createDerivedTeamTournament`. */
export interface CreateTeamOptions {
  rounds?: number;
  /** Further create-body fields (matchPointsForBye, pairingsAccordingTo, rrMode, …). */
  fields?: Record<string, unknown>;
  teams?: TeamPlan[];
  /** Create the tournament only (no players, no teams). */
  empty?: boolean;
}

async function ok(res: RawResponse, status: number, what: string): Promise<RawResponse> {
  expect(res.status, `${what}: ${JSON.stringify(res.body).slice(0, 400)}`).toBe(status);
  return res;
}

/** The team of `plan` with its players (bulk import of the persons not yet in, then the team and its roster). */
export async function addPlannedTeam(
  driver: TournamentDriver,
  ctx: TeamCtx,
  p: TeamPlan,
  extra: Record<string, unknown> = {},
): Promise<RawResponse> {
  await importPersons(driver, ctx, p.members);
  const created = await driver.rawRequest("POST", `/api/tournaments/${ctx.tid}/teams`, {
    name: p.name,
    shortName: p.shortName,
    ...extra,
  });
  await ok(created, 201, `create team ${p.handle}`);
  const id = (created.body as { id: string }).id;
  ctx.teamId.set(p.handle, id);
  ctx.handleOf.set(id, p.handle);
  await putMembers(driver, ctx, p.handle, p.members);
  return created;
}

/** `players/bulk` of the persons not yet imported; records their ids. */
export async function importPersons(driver: TournamentDriver, ctx: TeamCtx, personKeys: string[]): Promise<RawResponse | null> {
  const fresh = personKeys.filter((k) => !ctx.playerId.has(k));
  if (fresh.length === 0) return null;
  const bulk = await driver.rawRequest("POST", `/api/tournaments/${ctx.tid}/players/bulk`, {
    players: fresh.map(poolPlayerRow),
  });
  await ok(bulk, 201, "players/bulk");
  await refreshPlayerIds(driver, ctx);
  for (const k of fresh) expect(ctx.playerId.has(k), `${k} imported`).toBe(true);
  return bulk;
}

/** Re-read the player list into `ctx.playerId` / `ctx.personOf` (by the pool person's name). */
export async function refreshPlayerIds(driver: TournamentDriver, ctx: TeamCtx): Promise<PlayerRow[]> {
  const rows = await players(driver, ctx);
  const byName = new Map([...teamPool().persons.values()].map((p) => [p.name, p.personKey]));
  for (const r of rows) {
    const k = byName.get(r.name);
    if (!k) continue;
    ctx.playerId.set(k, r.id);
    ctx.personOf.set(r.id, k);
  }
  return rows;
}

/** A player row of `GET …/players`. */
export interface PlayerRow {
  id: string;
  name: string;
  active: boolean;
  startingRank: number;
  [key: string]: unknown;
}

/** `GET …/players`. */
export async function players(driver: TournamentDriver, ctx: TeamCtx): Promise<PlayerRow[]> {
  const res = await ok(await driver.rawRequest("GET", `/api/tournaments/${ctx.tid}/players`), 200, "players");
  return res.body as PlayerRow[];
}

/** `PUT …/teams/{id}/members` with the persons on boards 1..n; not asserted. */
export function putMembersRaw(driver: TournamentDriver, ctx: TeamCtx, handle: string, personKeys: string[]): Promise<RawResponse> {
  return driver.rawRequest("PUT", `/api/tournaments/${ctx.tid}/teams/${tid(ctx, handle)}/members`, {
    members: personKeys.map((k, i) => ({ playerId: pidOf(ctx, k), boardNumber: i + 1 })),
  });
}

/** `PUT …/teams/{id}/members`, asserted 200. */
export async function putMembers(driver: TournamentDriver, ctx: TeamCtx, handle: string, personKeys: string[]): Promise<RawResponse> {
  return ok(await putMembersRaw(driver, ctx, handle, personKeys), 200, `members of ${handle}`);
}

/** The team id of a handle. */
export function tid(ctx: TeamCtx, handle: string): string {
  const id = ctx.teamId.get(handle);
  if (!id) throw new Error(`no team ${handle}`);
  return id;
}

/** The player id of a person key. */
export function pidOf(ctx: TeamCtx, personKey: string): string {
  const id = ctx.playerId.get(personKey);
  if (!id) throw new Error(`no player ${personKey}`);
  return id;
}

/** Create the tournament of `type` (4 boards, published) with the starting teams. */
export async function createDerivedTeamTournament(
  driver: TournamentDriver,
  type: TeamType,
  opts: CreateTeamOptions = {},
): Promise<TeamCtx> {
  let b = new TournamentBuilder()
    .withName(`Altbach Mannschaft ${type} ${uniqueId()}`)
    .withDates("2026-06-14")
    .withLocation("Altbach")
    .withTimeControl("alle/0,5 plus 30 Sekunden Bronstein pro Zug");
  if (type === "SWISS_TEAM") b = b.swissTeam(BOARDS).withRounds(opts.rounds ?? 5);
  else if (type === "RR_TEAM") b = b.rrTeam(BOARDS).withRounds(opts.rounds ?? 7);
  else b = b.knockoutTeam(BOARDS).withRounds(opts.rounds ?? 3);
  const created = await driver.rawRequest("POST", "/api/tournaments", { ...b.build(), ...opts.fields });
  await ok(created, 201, `create ${type}`);
  const t = created.body as { id: string; publicSlug: string };
  const ctx: TeamCtx = {
    type,
    tid: t.id,
    publicSlug: t.publicSlug,
    teamId: new Map(),
    handleOf: new Map(),
    playerId: new Map(),
    personOf: new Map(),
    accepted: [],
  };
  if (opts.empty) return ctx;
  for (const p of opts.teams ?? startingTeams()) await addPlannedTeam(driver, ctx, p);
  return ctx;
}

/**
 * The context of a copy of `ctx` (`POST …/copy`): its teams and players
 * matched by name (a copy keeps the names, the ids are new).
 */
export async function copyContext(driver: TournamentDriver, ctx: TeamCtx, copyId: string): Promise<TeamCtx> {
  const t = (await driver.rawRequest("GET", `/api/tournaments/${copyId}`)).body as { publicSlug: string; type: TeamType };
  const copy: TeamCtx = {
    type: t.type,
    tid: copyId,
    publicSlug: t.publicSlug,
    teamId: new Map(),
    handleOf: new Map(),
    playerId: new Map(),
    personOf: new Map(),
    accepted: [],
  };
  const original = await rosters(driver, ctx);
  const handleByName = new Map(original.map((r) => [r.name, ctx.handleOf.get(r.id)!]));
  for (const r of await rosters(driver, copy)) {
    const h = handleByName.get(r.name);
    if (!h) continue;
    copy.teamId.set(h, r.id);
    copy.handleOf.set(r.id, h);
  }
  await refreshPlayerIds(driver, copy);
  return copy;
}

// ─── Rounds ───────────────────────────────────────────────────────────────

/** One board of a team round (GET …/rounds/{n}). */
export interface Board {
  id: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
}

/** One team match of a round (bye: no away team). */
export interface Match {
  id: string;
  homeTeamId: string;
  awayTeamId: string | null;
  homeTeam: { id: string; name: string };
  awayTeam: { id: string; name: string } | null;
  homeScore: number;
  awayScore: number;
  matchNumber: number;
  isManual?: boolean;
  koBracketSlot?: number | null;
  boardPairings: Board[];
}

/** A team round. */
export interface TeamRound {
  id: string;
  roundNumber: number;
  status: string;
  teamPairings: Match[];
  [key: string]: unknown;
}

/** `GET …/rounds/{n}`, asserted 200. */
export async function teamRound(driver: TournamentDriver, ctx: TeamCtx, n: number): Promise<TeamRound> {
  const res = await ok(await driver.rawRequest("GET", `/api/tournaments/${ctx.tid}/rounds/${n}`), 200, `round ${n}`);
  return res.body as TeamRound;
}

/** The rosters as `GET …/teams` answers them: team id → player ids (board order) and active flag. */
export interface Roster {
  id: string;
  name: string;
  active: boolean;
  startingRank: number;
  members: { playerId: string; boardNumber: number }[];
}

/** `GET …/teams`. */
export async function rosters(driver: TournamentDriver, ctx: TeamCtx): Promise<Roster[]> {
  const res = await ok(await driver.rawRequest("GET", `/api/tournaments/${ctx.tid}/teams`), 200, "teams");
  return res.body as Roster[];
}

/** A short "C06–C13" label of a match. */
export function matchLabel(ctx: TeamCtx, m: Pick<Match, "homeTeamId" | "awayTeamId">): string {
  const h = ctx.handleOf.get(m.homeTeamId) ?? m.homeTeamId;
  return m.awayTeamId ? `${h}–${ctx.handleOf.get(m.awayTeamId) ?? m.awayTeamId}` : `${h} bye`;
}

const RESULT_POINTS: Record<string, [number, number]> = {
  WHITE_WIN: [1, 0],
  BLACK_WIN: [0, 1],
  DRAW: [0.5, 0.5],
  WHITE_WIN_FORFEIT: [1, 0],
  BLACK_WIN_FORFEIT: [0, 1],
  DRAW_FORFEIT: [0.5, 0.5],
  DOUBLE_FORFEIT: [0, 0],
  NOT_PLAYED: [0, 0],
  BYE: [1, 0],
  HALF_POINT_BYE: [0.5, 0],
  ZERO_POINT_BYE: [0, 0],
};

/** Points of white / black of a board result. */
export function boardPoints(result: string): [number, number] {
  const p = RESULT_POINTS[result];
  if (!p) throw new Error(`unknown result ${result}`);
  return p;
}

/**
 * The board points of home and away of a match, computed from its boards and
 * the side each player sat on at the time of pairing (`sideOf`: player id →
 * team id, from the rosters when the round was paired).
 */
export function matchBoardPoints(m: Match, sideOf: ReadonlyMap<string, string>): { home: number; away: number } {
  let home = 0;
  let away = 0;
  for (const b of m.boardPairings) {
    if (m.awayTeamId === null) continue;
    const [w, bl] = boardPoints(b.result);
    const whiteHome = sideOf.get(b.whitePlayerId) === m.homeTeamId;
    if (whiteHome) {
      home += w;
      away += bl;
    } else {
      home += bl;
      away += w;
    }
  }
  return { home, away };
}

// ─── Deterministic results ────────────────────────────────────────────────

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The rating a board result is derived from (DWZ, else Elo, else 700 for an unrated child). */
export function personRating(personKey: string): number {
  const p = teamPool().persons.get(personKey);
  return p?.dwz ?? p?.elo ?? 700;
}

/** Where a board result came from. */
export interface ResultSource {
  boardPairingId: string;
  result: string;
  /** "real": the two really met at Altbach; "rating": Elo expectation + seeded draw. */
  source: "real" | "rating";
}

/**
 * The result of every open board (both players seated, NOT_PLAYED) of the
 * given matches: the recorded result where the two persons really met at
 * Altbach (flipped when the colours are reversed), otherwise derived from the
 * ratings (Elo expectation, a seeded draw band of ±10 %). Deterministic for a
 * seed.
 */
export function ratingBoardResults(
  ctx: TeamCtx,
  matches: readonly Match[],
  seed: number,
): ResultSource[] {
  const rng = mulberry32(seed);
  const { games } = teamPool();
  const out: ResultSource[] = [];
  for (const m of matches) {
    if (m.awayTeamId === null) continue;
    for (const b of m.boardPairings) {
      if (b.blackPlayerId === null || b.result !== "NOT_PLAYED") continue;
      const w = ctx.personOf.get(b.whitePlayerId);
      const bl = ctx.personOf.get(b.blackPlayerId);
      const u = rng();
      const real = w && bl ? games.get(pairKey(w, bl)) : undefined;
      if (real) {
        out.push({ boardPairingId: b.id, result: real.white === w ? real.result : flipResult(real.result), source: "real" });
        continue;
      }
      const e = 1 / (1 + 10 ** ((personRating(bl ?? "") - personRating(w ?? "")) / 400));
      const result = u < e - 0.1 ? "WHITE_WIN" : u < e + 0.1 ? "DRAW" : "BLACK_WIN";
      out.push({ boardPairingId: b.id, result, source: "rating" });
    }
  }
  return out;
}

/** `PATCH …/rounds/{n} { boardResults }`; not asserted. */
export function patchBoardResults(
  driver: TournamentDriver,
  ctx: TeamCtx,
  n: number,
  results: readonly { boardPairingId: string; result: string }[],
): Promise<RawResponse> {
  return driver.rawRequest("PATCH", `/api/tournaments/${ctx.tid}/rounds/${n}`, {
    boardResults: results.map((r) => ({ boardPairingId: r.boardPairingId, result: r.result })),
  });
}

/** Enter the derived results of every open board of the round (or of the matches `only` keeps), asserted 200. */
export async function playRound(
  driver: TournamentDriver,
  ctx: TeamCtx,
  n: number,
  seed: number,
  only?: (m: Match) => boolean,
): Promise<ResultSource[]> {
  const round = await teamRound(driver, ctx, n);
  const results = ratingBoardResults(ctx, round.teamPairings.filter((m) => !only || only(m)), seed);
  if (results.length > 0) await ok(await patchBoardResults(driver, ctx, n, results), 200, `results of round ${n}`);
  return results;
}

/** `PATCH …/rounds/{n}/team-pairings` (the team pairing editor); not asserted. */
export function patchTeamPairings(
  driver: TournamentDriver,
  ctx: TeamCtx,
  n: number,
  body: Record<string, unknown>,
  query = "",
): Promise<RawResponse> {
  return driver.rawRequest("PATCH", `/api/tournaments/${ctx.tid}/rounds/${n}/team-pairings${query}`, {
    additions: [],
    deletions: [],
    updates: [],
    ...body,
  });
}

// ─── Invariants ───────────────────────────────────────────────────────────

/** Options of `expectRoundInvariants`. */
export interface InvariantOptions {
  /** Teams that must be in exactly one match or the bye (default: every active team). */
  pairedTeams?: string[];
  /** Teams that must not be in the round at all. */
  absentTeams?: string[];
  /** player id → team id at the time of pairing (default: the rosters now). */
  sideOf?: ReadonlyMap<string, string>;
  /** Board count (default BOARDS). */
  boards?: number;
}

/**
 * The checks after every round: each listed team in exactly one match (or the
 * bye), nobody else; each player on at most one board of the round; every
 * board's players belong to the two teams of its match, on opposite sides; a
 * board with no black player is a forfeit win (`WHITE_WIN_FORFEIT`) of the
 * team that could staff it; the stored match score equals the board points.
 * Returns the round.
 */
export async function expectRoundInvariants(
  driver: TournamentDriver,
  ctx: TeamCtx,
  n: number,
  opts: InvariantOptions = {},
): Promise<TeamRound> {
  const round = await teamRound(driver, ctx, n);
  const teams = await rosters(driver, ctx);
  const sideOf =
    opts.sideOf ?? new Map(teams.flatMap((t) => t.members.map((m) => [m.playerId, t.id] as const)));
  const expected = opts.pairedTeams ?? teams.filter((t) => t.active).map((t) => t.id);
  const seen = new Map<string, number>();
  for (const m of round.teamPairings) {
    for (const t of [m.homeTeamId, m.awayTeamId]) if (t) seen.set(t, (seen.get(t) ?? 0) + 1);
  }
  const label = (id: string) => ctx.handleOf.get(id) ?? id;
  for (const t of expected) expect(seen.get(t) ?? 0, `R${n}: ${label(t)} in exactly one match`).toBe(1);
  for (const t of opts.absentTeams ?? []) expect(seen.get(t) ?? 0, `R${n}: ${label(t)} not paired`).toBe(0);
  if (!opts.pairedTeams) {
    expect([...seen.keys()].sort(), `R${n}: only active teams paired`).toEqual([...expected].sort());
  }
  const onBoard = new Map<string, number>();
  for (const m of round.teamPairings) {
    for (const b of m.boardPairings) {
      for (const p of [b.whitePlayerId, b.blackPlayerId]) if (p) onBoard.set(p, (onBoard.get(p) ?? 0) + 1);
      if (m.awayTeamId === null) continue;
      expect(b.boardNumber, `R${n} ${matchLabel(ctx, m)}: board number`).toBeLessThanOrEqual(opts.boards ?? BOARDS);
      const ws = sideOf.get(b.whitePlayerId);
      expect([m.homeTeamId, m.awayTeamId], `R${n} ${matchLabel(ctx, m)} board ${b.boardNumber}: white's team`).toContain(ws);
      if (b.blackPlayerId) {
        const bs = sideOf.get(b.blackPlayerId);
        expect([m.homeTeamId, m.awayTeamId], `R${n} ${matchLabel(ctx, m)} board ${b.boardNumber}: black's team`).toContain(bs);
        expect(bs, `R${n} ${matchLabel(ctx, m)} board ${b.boardNumber}: opposite sides`).not.toBe(ws);
      } else {
        // Generated as the present side's forfeit win; an arbiter may correct it to 0–0 (nobody came).
        expect(["WHITE_WIN_FORFEIT", "DOUBLE_FORFEIT"], `R${n} ${matchLabel(ctx, m)} board ${b.boardNumber}: empty side loses by forfeit`).toContain(
          b.result,
        );
      }
    }
    if (m.awayTeamId !== null) {
      const pts = matchBoardPoints(m, sideOf);
      expect({ home: m.homeScore, away: m.awayScore }, `R${n} ${matchLabel(ctx, m)}: stored score = board points`).toEqual(pts);
    }
  }
  for (const [p, count] of onBoard) expect(count, `R${n}: player ${ctx.personOf.get(p) ?? p} on one board`).toBe(1);
  return round;
}

// ─── Standings ────────────────────────────────────────────────────────────

/** Match points and board points of one team. */
export interface TeamScore {
  matchPoints: number;
  boardPoints: number;
}

/**
 * The team table computed from the rounds (independent of the app's
 * calculator): per match the stored board points (checked against the boards
 * by `expectRoundInvariants`), match points by `pairingsAccordingTo`
 * (GAME_POINTS_1_HALF_0: the board points; MATCH_POINTS_2_1_0: 2/1/0, a 0–0
 * lost by both — D3.1), a bye
 * `matchPointsForBye` match points and `pointsForBye` × boards board points.
 * `uncreditedAfter` (team id → round): a withdrawn team of a team round robin
 * that came to no match after that round is credited nothing for its later
 * rows — bye or forfeited match (open issues A14); the scenario states the
 * round, the helper does not infer it.
 */
export async function expectedTeamTable(
  driver: TournamentDriver,
  ctx: TeamCtx,
  roundNumbers: number[],
  settings: {
    pairingsAccordingTo: string;
    matchPointsForBye: number;
    pointsForBye: number;
    boards?: number;
    uncreditedAfter?: ReadonlyMap<string, number>;
  },
): Promise<Map<string, TeamScore>> {
  const out = new Map<string, TeamScore>();
  const add = (t: string, mp: number, bp: number) => {
    const s = out.get(t) ?? { matchPoints: 0, boardPoints: 0 };
    s.matchPoints += mp;
    s.boardPoints += bp;
    out.set(t, s);
  };
  // A 0–0 match is lost by both teams, not drawn (docs/plans/arbiter-case-decisions.md
  // D3.1, 0d7c0126): a level match is a draw only above zero board points.
  const mp = (a: number, b: number) =>
    settings.pairingsAccordingTo === "MATCH_POINTS_2_1_0" ? (a > b ? 2 : a === b && a > 0 ? 1 : 0) : a;
  const credited = (t: string, n: number) => n <= (settings.uncreditedAfter?.get(t) ?? Infinity);
  for (const n of roundNumbers) {
    for (const m of (await teamRound(driver, ctx, n)).teamPairings) {
      if (m.awayTeamId === null) {
        if (credited(m.homeTeamId, n)) add(m.homeTeamId, settings.matchPointsForBye, settings.pointsForBye * (settings.boards ?? BOARDS));
        continue;
      }
      if (credited(m.homeTeamId, n)) add(m.homeTeamId, mp(m.homeScore, m.awayScore), m.homeScore);
      if (credited(m.awayTeamId, n)) add(m.awayTeamId, mp(m.awayScore, m.homeScore), m.awayScore);
    }
  }
  return out;
}

/** A team standings row as the arbiter standings GET, public standings.json and the kiosk snapshot answer it. */
export interface TeamStandingsRow {
  rank: number;
  teamId: string;
  name: string;
  matchPoints: number;
  gamePoints: number;
  withdrawn?: boolean;
  tiebreaks: { type: string; value: number }[];
  [key: string]: unknown;
}

/**
 * The team standings rows of every surface: arbiter GET, public standings.json,
 * kiosk snapshot (`arbiterOnly`: the arbiter GET only — a test copy is never public).
 */
export async function teamStandingsSurfaces(
  driver: TournamentDriver,
  ctx: TeamCtx,
  opts: { arbiterOnly?: boolean } = {},
): Promise<Record<string, TeamStandingsRow[]>> {
  const get = async (path: string) => {
    const res = await driver.rawRequest("GET", path);
    expect(res.status, `${path}: ${JSON.stringify(res.body).slice(0, 300)}`).toBe(200);
    return res.body as Record<string, unknown>;
  };
  const p = `/api/public/tournaments/${ctx.publicSlug}`;
  const arbiter = ((await get(`/api/tournaments/${ctx.tid}/standings`)) as { rows: TeamStandingsRow[] }).rows;
  if (opts.arbiterOnly) return { arbiter };
  return {
    arbiter,
    "public standings.json": ((await get(`${p}/standings.json`)) as { data: { rows: TeamStandingsRow[] } }).data.rows,
    "kiosk snapshot": ((await get(`${p}/snapshot/standings`)) as { rows: TeamStandingsRow[] }).rows,
  };
}

/**
 * Every surface shows the computed table (match points, board points) for
 * every team, the same ranks and the same tiebreak values as the arbiter
 * standings, and `withdrawn` exactly on the teams listed. Returns the arbiter rows.
 */
export async function expectTeamStandings(
  driver: TournamentDriver,
  ctx: TeamCtx,
  expected: Map<string, TeamScore>,
  withdrawn: readonly string[] = [],
  opts: { arbiterOnly?: boolean } = {},
): Promise<TeamStandingsRow[]> {
  const surfaces = await teamStandingsSurfaces(driver, ctx, opts);
  const teams = await rosters(driver, ctx);
  const want = Object.fromEntries(
    teams.map((t) => {
      const s = expected.get(t.id) ?? { matchPoints: 0, boardPoints: 0 };
      return [ctx.handleOf.get(t.id) ?? t.id, { mp: s.matchPoints, bp: s.boardPoints }];
    }),
  );
  const arbiter = surfaces.arbiter;
  for (const [surface, rows] of Object.entries(surfaces)) {
    const got = Object.fromEntries(rows.map((r) => [ctx.handleOf.get(r.teamId) ?? r.teamId, { mp: r.matchPoints, bp: r.gamePoints }]));
    expect.soft(got, `${ctx.type} ${surface}: match points / board points`).toEqual(want);
    expect
      .soft(
        rows.map((r) => ({ team: ctx.handleOf.get(r.teamId), rank: r.rank, tb: r.tiebreaks.map((x) => x.value) })),
        `${ctx.type} ${surface}: ranks and tiebreaks equal the arbiter standings`,
      )
      .toEqual(arbiter.map((r) => ({ team: ctx.handleOf.get(r.teamId), rank: r.rank, tb: r.tiebreaks.map((x) => x.value) })));
  }
  const marked = arbiter.filter((r) => r.withdrawn).map((r) => ctx.handleOf.get(r.teamId)).sort();
  expect(marked, `${ctx.type}: withdrawn mark in the standings`).toEqual(withdrawn.map((h) => h).sort());
  return arbiter;
}

/** Match points and board points per team name from the Excel standings export (the last "Standings" sheet). */
export async function excelTeamStandings(
  driver: TournamentDriver,
  request: APIRequestContext,
  ctx: TeamCtx,
): Promise<Map<string, { mp: number; bp: number }>> {
  const res = await request.get(`/api/tournaments/${ctx.tid}/export/excel?type=standings`);
  expect(res.status(), "excel standings").toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Uint8Array.from(await res.body()).buffer);
  const sheet = wb.worksheets[wb.worksheets.length - 1];
  const out = new Map<string, { mp: number; bp: number }>();
  const names = new Set((await rosters(driver, ctx)).map((t) => t.name));
  sheet.eachRow((row) => {
    const name = String(row.getCell(2).value ?? "");
    if (names.has(name)) out.set(name, { mp: Number(row.getCell(4).value), bp: Number(row.getCell(5).value) });
  });
  return out;
}

// ─── Readiness ────────────────────────────────────────────────────────────

/** The readiness GET with its notices. */
export interface TeamReadiness {
  ready: boolean;
  nextRoundNumber: number | null;
  blocks: BlockedBody[];
  notices: (BlockedBody & { teams: { id: string; name: string; missingBoards?: number }[] })[];
}

/** `GET …/rounds/next/readiness`, asserted 200. */
export async function teamReadiness(driver: TournamentDriver, ctx: TeamCtx): Promise<TeamReadiness> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${ctx.tid}/rounds/next/readiness`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as TeamReadiness;
}

/** The notices as `{ code: { handle: missingBoards | 0 } }`. */
export function noticeMap(ctx: TeamCtx, r: TeamReadiness): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const n of r.notices) {
    expect(n.block.overridable, `${n.code} never blocks`).toBe(false);
    out[n.code] = Object.fromEntries(n.teams.map((t) => [ctx.handleOf.get(t.id) ?? t.name, t.missingBoards ?? 0]));
  }
  return out;
}

// ─── Small arbiter actions ────────────────────────────────────────────────

/** `POST …/teams/sort { mode: "rating_avg" }` (the arbiter's "sort by average rating"), asserted 200. */
export async function sortTeams(driver: TournamentDriver, ctx: TeamCtx): Promise<void> {
  const res = await driver.rawRequest("POST", `/api/tournaments/${ctx.tid}/teams/sort`, { mode: "rating_avg" });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/** `PATCH …/players/{id} { active }` by person key, asserted 200. */
export async function setPlayerActive(driver: TournamentDriver, ctx: TeamCtx, personKey: string, active: boolean): Promise<void> {
  const res = await driver.rawRequest("PATCH", `/api/tournaments/${ctx.tid}/players/${pidOf(ctx, personKey)}`, { active });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/** `PATCH …/teams/{id} { active }` by handle, asserted 200. */
export async function setTeamActive(driver: TournamentDriver, ctx: TeamCtx, handle: string, active: boolean): Promise<void> {
  const res = await driver.rawRequest("PATCH", `/api/tournaments/${ctx.tid}/teams/${tid(ctx, handle)}`, { active });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/** Pairs of teams that met in the given rounds ("idA|idB"). */
export async function metPairs(driver: TournamentDriver, ctx: TeamCtx, rounds: number[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const n of rounds) {
    for (const m of (await teamRound(driver, ctx, n)).teamPairings) if (m.awayTeamId) out.add(pairKey(m.homeTeamId, m.awayTeamId));
  }
  return out;
}

/** Teams that had a bye in the given rounds. */
export async function byeTeams(driver: TournamentDriver, ctx: TeamCtx, rounds: number[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const n of rounds) {
    for (const m of (await teamRound(driver, ctx, n)).teamPairings) if (!m.awayTeamId) out.add(m.homeTeamId);
  }
  return out;
}

export { pairKey };

/** A perfect matching of `ids` avoiding the `forbidden` pairs (small fields: backtracking); null if none. */
export function matchAvoiding(ids: string[], forbidden: ReadonlySet<string>): [string, string][] | null {
  if (ids.length === 0) return [];
  const [first, ...rest] = ids;
  for (const other of rest) {
    if (forbidden.has(pairKey(first, other))) continue;
    const tail = matchAvoiding(
      rest.filter((x) => x !== other),
      forbidden,
    );
    if (tail) return [[first, other], ...tail];
  }
  return null;
}

/**
 * The result of `board` that makes `winnerTeamId` win it (`kind` "game": an
 * ordinary win, "forfeit": a win by forfeit, "draw").
 */
export function resultFor(
  board: Board,
  winnerTeamId: string | null,
  sideOf: ReadonlyMap<string, string>,
  kind: "game" | "forfeit" | "draw" = "game",
): string {
  if (kind === "draw" || winnerTeamId === null) return "DRAW";
  const whiteWins = sideOf.get(board.whitePlayerId) === winnerTeamId;
  if (kind === "forfeit") return whiteWins ? "WHITE_WIN_FORFEIT" : "BLACK_WIN_FORFEIT";
  return whiteWins ? "WHITE_WIN" : "BLACK_WIN";
}

/** player id → team id from the rosters now. */
export async function sideMap(driver: TournamentDriver, ctx: TeamCtx): Promise<Map<string, string>> {
  return new Map((await rosters(driver, ctx)).flatMap((t) => t.members.map((m) => [m.playerId, t.id] as const)));
}

// ─── Closing sweep for a team tournament ──────────────────────────────────

/**
 * Probes of `closingSweep` a team tournament answers with a refusal by design
 * (judged "lt500"): the player cards read individual pairings only
 * (open-issues-after-refactoring.md, "Team tournaments: player cards … read
 * round.pairings only"); a single-stage knockout's standings / crosstable
 * Excel exports (open-issues A2: "the export answers with a plain-text 400")
 * and its public crosstable.json (no crosstable for a bracket). Its progress
 * table is built since F-C3 (the bracket's own) and must answer 200.
 */
export function refusedTeamProbes(type: TeamType): string[] {
  const all = ["excel player-cards"];
  if (type !== "KNOCKOUT_TEAM") return all;
  return [...all, "excel standings", "excel standings-2col", "excel crosstable", "public crosstable.json"];
}

/**
 * `closingSweep` of e2e/helpers/altbach.ts for a team tournament: the same
 * probes (`sweepProbes`) over the given rounds, the refusals of
 * `refusedTeamProbes` judged "< 500" only, the TRF16 export (individual
 * tournaments only) "< 500". Every BLOCK_OVERRIDDEN in `expectedOverrides`
 * must be in the audit trail.
 */
export async function teamClosingSweep(
  driver: TournamentDriver,
  ctx: TeamCtx,
  roundNumbers: number[],
  opts: { expectedOverrides?: string[] } = {},
): Promise<{ overrides: string[]; failures: string[] }> {
  const fake = {
    fixture: { id: `derived-${ctx.type}`, type: "WAM", rounds: roundNumbers.map((number) => ({ number })) },
    tournamentId: ctx.tid,
    publicSlug: ctx.publicSlug,
    eventId: null,
    playerIdByKey: ctx.playerId,
    keyByPlayerId: ctx.personOf,
    acceptedBlocks: [],
  } as unknown as AltbachContext;
  const refused = new Set(refusedTeamProbes(ctx.type));
  const failures: string[] = [];
  for (const probe of sweepProbes(fake)) {
    const res = await driver.rawRequest("GET", probe.path);
    if (res.status >= 500) {
      failures.push(`${probe.name}: ${res.status}`);
      continue;
    }
    if (refused.has(probe.name) || probe.expect === "lt500") continue;
    const type = res.headers["content-type"] ?? "";
    const body = res.body;
    if (res.status !== 200) failures.push(`${probe.name}: ${res.status} ${JSON.stringify(body).slice(0, 150)}`);
    else if (probe.kind === "json" && (typeof body !== "object" || body === null)) failures.push(`${probe.name}: not JSON`);
    else if (probe.kind === "xlsx" && !type.includes("spreadsheetml")) failures.push(`${probe.name}: ${type}`);
    else if (probe.kind === "html" && (!type.includes("text/html") || !String(body).includes("</html>"))) {
      failures.push(`${probe.name}: no HTML document`);
    }
  }
  expect(failures, `${ctx.type}: closing sweep`).toEqual([]);
  const overrides = await overriddenBlocks(driver, ctx.tid);
  for (const code of opts.expectedOverrides ?? []) expect(overrides, `BLOCK_OVERRIDDEN ${code}`).toContain(code);
  return { overrides, failures };
}

/** The audit entries of the tournament (newest first, all pages up to 1000). */
export async function auditEntries(
  driver: TournamentDriver,
  ctx: TeamCtx,
): Promise<{ type: string; payload: { meta?: Record<string, unknown> } | null; entity?: unknown }[]> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${ctx.tid}/audit?limit=200`);
  expect(res.status).toBe(200);
  return (res.body as { items: { type: string; payload: { meta?: Record<string, unknown> } | null }[] }).items;
}
