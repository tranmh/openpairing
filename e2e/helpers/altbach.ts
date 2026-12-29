/**
 * Replay of the Altbach 2026 tournament day (e2e/fixtures/altbach-2026) through
 * the app's HTTP API — the shared backbone of `e2e/tests/api/altbach-day/`.
 *
 * - `loadAltbach` / `loadExpectations`: the typed fixtures.
 * - `toPlayers` / `createAltbachTournament`: the field, imported in the
 *   fixture's starting order (the bulk import numbers players in array order;
 *   the app has no "set starting rank" route for Swiss / WAM, see
 *   `toPlayers`).
 * - `replayRound`: one round, either exactly as recorded ("forced": the round
 *   made by hand + the pairing editor) or paired by the app's engine
 *   ("engine": recorded results where the pair met in reality, seeded ones
 *   otherwise, and a pairing diff vs SwissChess).
 * - `applyWithdrawals`, `expectScores`, `closingSweep`, `tracked`.
 *
 * Every request goes through `driver.rawRequest`, so `tracked(driver)` sees it
 * and can assert that nothing answered ≥ 500.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type APIRequestContext, type PlaywrightWorkerArgs } from "@playwright/test";
import type { PairingData, RoundData, TournamentDriver } from "../drivers/tournament-driver";
import { TournamentBuilder } from "../data/tournament-builder";
import { seededRandom } from "../data/result-generators";
import type {
  AltbachExpectation,
  AltbachExpectations,
  AltbachGame,
  AltbachGameResult,
  AltbachPlayer,
  AltbachTournament,
  AltbachTournamentId,
} from "../fixtures/altbach-2026/types";
import { postRound, roundQuery, type BlockedBody, type PostRoundOptions, type RawResponse } from "./blocks";
import { attachToEvent } from "./events";
import { setActive } from "./entrants";
import { expectValidTrf } from "./assertions";
import { uniqueId } from "./unique-id";
import { promoteToArbiter } from "./db-admin";

// ─── Fixtures ─────────────────────────────────────────────────────────────

const FIXTURE_DIR = resolve(__dirname, "..", "fixtures", "altbach-2026");

/** The five Swiss tournaments of the day, in fixture order. */
export const ALTBACH_SWISS_IDS: AltbachTournamentId[] = [
  "wjpt-u08",
  "wjpt-u10",
  "wjpt-u12",
  "ssgt-kl1-2",
  "ssgt-kl3-7",
];

/** All six tournaments of the day. */
export const ALTBACH_IDS: AltbachTournamentId[] = ["wam", ...ALTBACH_SWISS_IDS];

const fixtureCache = new Map<string, unknown>();

function readJson<T>(file: string): T {
  if (!fixtureCache.has(file)) {
    fixtureCache.set(file, JSON.parse(readFileSync(resolve(FIXTURE_DIR, file), "utf8")));
  }
  // A deep copy: specs may mutate what they get.
  return structuredClone(fixtureCache.get(file)) as T;
}

/** The pseudonymized fixture of one tournament (`wam`, `wjpt-u08`, …). */
export function loadAltbach(id: AltbachTournamentId): AltbachTournament {
  return readJson<AltbachTournament>(`${id}.json`);
}

/** `expectations.json`: final scores, withdrawals, byes, forfeits, shared persons. */
export function loadExpectations(): AltbachExpectations {
  return readJson<AltbachExpectations>("expectations.json");
}

// ─── Players ──────────────────────────────────────────────────────────────

/** Options of `toPlayers`. */
export interface ToPlayersOptions {
  /**
   * "email" (default): every person gets a synthetic e-mail derived from its
   * `personKey` (`p102@altbach.e2e-test.local`), so the app recognises the
   * same person in two tournaments of one event (`isSamePerson`: same e-mail
   * and same name; the fixtures carry no FIDE / DSB id). "none": no e-mail.
   */
  identity?: "email" | "none";
  /** Only these player keys (default: all). */
  keys?: readonly string[];
}

/** The fixture's players in import order: WAM by group then rank in group, Swiss by starting rank. */
export function importOrder(fixture: AltbachTournament, keys?: readonly string[]): AltbachPlayer[] {
  const wanted = keys ? new Set(keys) : null;
  return fixture.players
    .filter((p) => !wanted || wanted.has(p.key))
    .sort((a, b) => (a.groupNumber ?? 0) - (b.groupNumber ?? 0) || a.startingRank - b.startingRank);
}

/** The synthetic e-mail of a person (see `ToPlayersOptions.identity`). */
export function personEmail(p: Pick<AltbachPlayer, "personKey">): string {
  return `${p.personKey.toLowerCase()}@altbach.e2e-test.local`;
}

/**
 * The `POST …/players/bulk` payload (`bulkPlayersSchema` → `playerFormSchema`):
 * `name`, `ratingNational` = DWZ (0 unrated), `ratingInternational` = Elo (0
 * unrated), `club`, `federation`, `birthDate` (the birth year, accepted as
 * "YYYY"), `sex` ("M" / "F"; the fixture's "W" becomes "F"), `klassenstufe`
 * (the SSGT category, e.g. "Kl 3/4"), `group` (WAM letter), `email` (identity).
 *
 * Starting order: the bulk route numbers the new players `max + 1 + i` in
 * array order, so the array is in the fixture's order (`importOrder`) and the
 * app's starting ranks equal the fixture's (Swiss: `startingRank`; WAM: the
 * groups in order, each in its in-group order — the WAM schedule seats a group
 * by starting rank, so its Berger rounds equal SwissChess'). There is no
 * route that sets a Swiss / WAM starting rank directly (`players/seeding` is
 * knockout-only, `players/resort` sorts by rating or draws lots), and the
 * SSGT fields are unrated (the rating sort orders them by name), so where the
 * fixture's order is not the rating order round 1 meets PARTICIPANTS_NOT_SORTED
 * (ssgt-kl1-2: A102 is number 17; wam: groups are not rating-sorted); the
 * replay accepts it (`ack`) and keeps the recorded order.
 */
export function toPlayers(fixture: AltbachTournament, opts: ToPlayersOptions = {}): Record<string, unknown>[] {
  const identity = opts.identity ?? "email";
  return importOrder(fixture, opts.keys).map((p) => {
    const row: Record<string, unknown> = {
      name: p.name,
      ratingNational: p.dwz ?? 0,
      ratingInternational: p.elo ?? 0,
    };
    if (p.club) row.club = p.club;
    if (p.federation) row.federation = p.federation;
    if (p.birthYear) row.birthDate = String(p.birthYear);
    if (p.sex) row.sex = p.sex === "W" ? "F" : p.sex;
    if (p.category) row.klassenstufe = p.category;
    if (p.group) row.group = p.group;
    if (identity === "email") row.email = personEmail(p);
    return row;
  });
}

// ─── Context ──────────────────────────────────────────────────────────────

/** One replayed tournament: the fixture, the app's ids, and what was accepted on the way. */
export interface AltbachContext {
  fixture: AltbachTournament;
  tournamentId: string;
  publicSlug: string;
  eventId: string | null;
  playerIdByKey: Map<string, string>;
  keyByPlayerId: Map<string, string>;
  /** Block codes accepted by `createRound` (each acceptance once per round, in order). */
  acceptedBlocks: string[];
}

/** Options of `createAltbachTournament`. */
export interface CreateAltbachOptions extends ToPlayersOptions {
  /** Tournament name; default `<fixture name> <unique id>`. */
  name?: string;
  /** Attach to this event (`PUT …/event`). */
  eventId?: string;
  /** Adjust the builder (engine, scoring, …) before the create. */
  builder?: (b: TournamentBuilder) => TournamentBuilder;
  /** Further create-body fields, merged last. */
  fields?: Record<string, unknown>;
}

/** The player id of a fixture key; throws for an unknown key. */
export function pid(ctx: AltbachContext, key: string): string {
  const id = ctx.playerIdByKey.get(key);
  if (!id) throw new Error(`${ctx.fixture.id}: no player ${key}`);
  return id;
}

/** The fixture key of a player id (the id itself when unknown). */
export function keyOf(ctx: AltbachContext, playerId: string | null | undefined): string {
  if (!playerId) return "-";
  return ctx.keyByPlayerId.get(playerId) ?? playerId;
}

/**
 * Create the tournament of the fixture (SWISS with its round count, or WAM),
 * attach it to the event, import the players (`toPlayers`) and assert that the
 * app's starting ranks are the import order.
 */
export async function createAltbachTournament(
  driver: TournamentDriver,
  fixture: AltbachTournament,
  opts: CreateAltbachOptions = {},
): Promise<AltbachContext> {
  let builder = new TournamentBuilder()
    .withName(opts.name ?? `${fixture.name} ${uniqueId()}`)
    .withRounds(fixture.roundCount)
    .withDates(fixture.date)
    .withLocation("Altbach")
    .withTimeControl(fixture.timeControl);
  builder = fixture.type === "WAM" ? builder.wam() : builder.swiss();
  if (opts.builder) builder = opts.builder(builder);
  const body = {
    ...builder.build(),
    ...(fixture.id.startsWith("ssgt") ? { isSchoolTournament: true } : {}),
    ...opts.fields,
  };
  const created = await driver.rawRequest("POST", "/api/tournaments", body);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const t = created.body as { id: string; publicSlug: string };
  if (opts.eventId) await attachToEvent(driver, t.id, opts.eventId);

  const players = toPlayers(fixture, opts);
  const bulk = await driver.rawRequest("POST", `/api/tournaments/${t.id}/players/bulk`, { players });
  expect(bulk.status, JSON.stringify(bulk.body)).toBe(201);
  expect((bulk.body as { imported: number }).imported).toBe(players.length);

  const listed = await driver.rawRequest("GET", `/api/tournaments/${t.id}/players`);
  expect(listed.status).toBe(200);
  const rows = listed.body as { id: string; name: string; startingRank: number }[];
  const byName = new Map(rows.map((r) => [r.name, r]));
  const playerIdByKey = new Map<string, string>();
  const order = importOrder(fixture, opts.keys);
  order.forEach((p, i) => {
    const row = byName.get(p.name);
    expect(row, `${fixture.id}: ${p.name} imported`).toBeDefined();
    expect(row!.startingRank, `${fixture.id}: starting rank of ${p.key}`).toBe(i + 1);
    playerIdByKey.set(p.key, row!.id);
  });
  return {
    fixture,
    tournamentId: t.id,
    publicSlug: t.publicSlug,
    eventId: opts.eventId ?? null,
    playerIdByKey,
    keyByPlayerId: new Map([...playerIdByKey].map(([k, v]) => [v, k])),
    acceptedBlocks: [],
  };
}

// ─── Rounds ───────────────────────────────────────────────────────────────

/** Blocks `createRound` accepts by default: the fixture's own starting order. */
export const DEFAULT_ACCEPTED_BLOCKS = ["PARTICIPANTS_NOT_SORTED"];

/**
 * `POST …/rounds` (with the given flags), accepting each overridable block
 * named in `accept` once (`?ack=`) and recording it in `ctx.acceptedBlocks`.
 * Asserts 201; returns the created round(s).
 */
export async function createRound(
  driver: TournamentDriver,
  ctx: AltbachContext,
  opts: PostRoundOptions & { accept?: readonly string[] } = {},
): Promise<RawResponse> {
  const accept = opts.accept ?? DEFAULT_ACCEPTED_BLOCKS;
  const ack = [...(opts.ack ?? [])];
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
    expect(res.status, `POST rounds${roundQuery({ ...opts, ack })}: ${JSON.stringify(res.body)}`).toBe(201);
    return res;
  }
  throw new Error("createRound: too many blocks");
}

/** `GET …/rounds/{n}`, asserted 200. */
export async function getRound(driver: TournamentDriver, ctx: AltbachContext, n: number): Promise<RoundData> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${ctx.tournamentId}/rounds/${n}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as RoundData;
}

/** `PATCH …/rounds/{n} { results }`, asserted 200 (skipped when empty). */
export async function submitResults(
  driver: TournamentDriver,
  ctx: AltbachContext,
  n: number,
  results: { pairingId: string; result: string }[],
): Promise<RawResponse | null> {
  if (results.length === 0) return null;
  const res = await driver.rawRequest("PATCH", `/api/tournaments/${ctx.tournamentId}/rounds/${n}`, { results });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res;
}

const FLIP: Record<string, AltbachGameResult> = {
  WHITE_WIN: "BLACK_WIN",
  BLACK_WIN: "WHITE_WIN",
  DRAW: "DRAW",
  WHITE_WIN_FORFEIT: "BLACK_WIN_FORFEIT",
  BLACK_WIN_FORFEIT: "WHITE_WIN_FORFEIT",
  DOUBLE_FORFEIT: "DOUBLE_FORFEIT",
  DRAW_FORFEIT: "DRAW_FORFEIT",
};

/** The result seen from the other colour (a game whose colours are reversed). */
export function flipResult(result: AltbachGameResult): AltbachGameResult {
  return FLIP[result];
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** A recorded game with the round it was played in. */
export interface RecordedGame extends AltbachGame {
  round: number;
}

/** Every recorded game of the fixture by unordered pair of player keys (all rounds). */
export function recordedGamesByPair(fixture: AltbachTournament): Map<string, RecordedGame[]> {
  const out = new Map<string, RecordedGame[]>();
  for (const r of fixture.rounds) {
    for (const g of r.games) {
      const k = pairKey(g.white, g.black);
      const list = out.get(k) ?? [];
      list.push({ ...g, round: r.number });
      out.set(k, list);
    }
  }
  return out;
}

/** The recorded round `n` of the fixture. */
export function recordedRound(fixture: AltbachTournament, n: number) {
  const r = fixture.rounds.find((x) => x.number === n);
  if (!r) throw new Error(`${fixture.id}: no recorded round ${n}`);
  return r;
}

/** Options of `replayRound`. */
export interface ReplayOptions {
  /** "forced": exactly the recorded pairings; "engine": the app pairs. */
  mode: "forced" | "engine";
  /** Overridable blocks the round creation may accept (default `DEFAULT_ACCEPTED_BLOCKS`). */
  accept?: readonly string[];
  /** Base seed of the seeded results (engine mode); default 2026. */
  seed?: number;
  /** Enter the results (default true); false leaves the round PAIRED. */
  results?: boolean;
  /**
   * Engine mode, round 1: `?unratedLottery=1` — draw the unrated players'
   * starting ranks and switch the policy to SORT_TO_END (the UI's answer to
   * the 400 NO_RATING_FOR_DISPLAY). Without it, an unrated field needs
   * `createAltbachTournament(…, { fields: { unratedHandling: "SORT_TO_END" } })`
   * (keeps the fixture's order) or the engine refuses with that 400.
   */
  unratedLottery?: boolean;
}

/** What `replayRound` did, also pushed as a test annotation `altbach-round`. */
export interface ReplaySummary {
  tournament: AltbachTournamentId;
  roundNumber: number;
  mode: "forced" | "engine";
  /** Games the app paired as they were paired in reality in this round (any colours). */
  same: number;
  /** Games the app paired that did not happen in this round. */
  different: number;
  /** Of `same` (WAM: of every app game found in the record): colours reversed vs the record. */
  coloursReversed: number;
  /** WAM: games the app schedules in another round than SwissChess did. */
  otherRound: number;
  /** Bye players of the app's round (keys) vs the record's. */
  byes: { app: string[]; recorded: string[] };
  /** Results entered from the record vs seeded. */
  recordedResults: number;
  seededResults: number;
  /** App pairings not in the record at all (keys "white-black"). */
  unrecorded: string[];
  /** SWISS forced: the players the round made by hand seeded a bye row for (the active ones). */
  handMadeRows: string[];
}

/**
 * Replay round `n` of the context's tournament.
 *
 * SWISS, forced: `POST …/rounds?manual=1` creates the round with one bye row
 * per active player (result from `pointsForBye`, here `BYE`); one
 * `PATCH …/rounds/n/pairings` turns them into the recorded games — for each
 * game the white player's row is updated (`{ pairingId, whitePlayerId,
 * blackPlayerId, boardNumber }`, which resets its bye result to NOT_PLAYED),
 * the black player's own row deleted, the recorded bye players keep their row
 * (renumbered after the games), the rows of everyone not in the round are
 * deleted. Then one `PATCH …/rounds/n { results }` with the recorded results
 * (`BLACK_WIN_FORFEIT` included).
 *
 * SWISS, engine: `POST …/rounds` (blocks in `accept` acknowledged), then the
 * recorded result for every game whose pair met in this round in reality
 * (flipped when the colours are reversed), `seededRandom` for the others.
 *
 * WAM (both modes): the app generates the whole group phase on the first call
 * (Berger tables, every group seated by starting rank); every app game gets the
 * result of the same pair's recorded game wherever it was played (flipped when
 * the colours are reversed) — results follow the pair, not the round number.
 * In forced mode an app game without a recorded pair fails the test.
 */
export async function replayRound(
  driver: TournamentDriver,
  ctx: AltbachContext,
  n: number,
  opts: ReplayOptions,
): Promise<ReplaySummary> {
  const { fixture } = ctx;
  const recorded = recordedRound(fixture, n);
  const accept = opts.accept ?? DEFAULT_ACCEPTED_BLOCKS;
  const wam = fixture.type === "WAM";

  let round: RoundData;
  let handMadeRows: string[] = [];
  if (wam) {
    if (n === 1) await createRound(driver, ctx, { accept });
    round = await getRound(driver, ctx, n);
  } else if (opts.mode === "forced") {
    const created = await createRound(driver, ctx, { manual: true, accept });
    const handMade = created.body as RoundData;
    expect(handMade.roundNumber).toBe(n);
    handMadeRows = (handMade.pairings ?? []).map((p) => keyOf(ctx, p.whitePlayerId)).sort();
    await pairAsRecorded(driver, ctx, n, handMade.pairings ?? []);
    round = await getRound(driver, ctx, n);
  } else {
    const created = await createRound(driver, ctx, { accept, unratedLottery: n === 1 && opts.unratedLottery });
    expect((created.body as RoundData).roundNumber).toBe(n);
    round = await getRound(driver, ctx, n);
  }

  const pairings = round.pairings ?? [];
  const games = pairings.filter((p) => p.blackPlayerId !== null);
  const thisRound = new Map(recorded.games.map((g) => [pairKey(g.white, g.black), g]));
  const anyRound = recordedGamesByPair(fixture);

  const summary: ReplaySummary = {
    tournament: fixture.id,
    roundNumber: n,
    mode: opts.mode,
    same: 0,
    different: 0,
    coloursReversed: 0,
    otherRound: 0,
    byes: {
      app: pairings.filter((p) => p.blackPlayerId === null).map((p) => keyOf(ctx, p.whitePlayerId)).sort(),
      recorded: recorded.byes.map((b) => b.player).sort(),
    },
    recordedResults: 0,
    seededResults: 0,
    unrecorded: [],
    handMadeRows,
  };

  const results: { pairingId: string; result: string }[] = [];
  const unmatched: PairingData[] = [];
  for (const p of games) {
    const w = keyOf(ctx, p.whitePlayerId);
    const b = keyOf(ctx, p.blackPlayerId);
    const k = pairKey(w, b);
    let rec: (AltbachGame & { round?: number }) | undefined = thisRound.get(k);
    if (rec) {
      summary.same++;
    } else {
      summary.different++;
      if (wam) {
        const elsewhere = anyRound.get(k)?.[0];
        if (elsewhere) {
          summary.otherRound++;
          rec = elsewhere;
        }
      }
    }
    if (!rec) {
      summary.unrecorded.push(`${w}-${b}`);
      unmatched.push(p);
      continue;
    }
    const reversed = rec.white !== w;
    if (reversed) summary.coloursReversed++;
    results.push({ pairingId: p.id, result: reversed ? flipResult(rec.result) : rec.result });
    summary.recordedResults++;
  }

  if (opts.mode === "forced") {
    expect(summary.unrecorded, `${fixture.id} R${n}: app games not in the record`).toEqual([]);
    if (!wam) {
      expect(summary.different).toBe(0);
      expect(summary.byes.app).toEqual(summary.byes.recorded);
    }
  }
  for (const r of seededRandom(unmatched, (opts.seed ?? 2026) * 100 + n)) {
    results.push(r);
    summary.seededResults++;
  }

  if (opts.results !== false) await submitResults(driver, ctx, n, results);
  test.info().annotations.push({ type: "altbach-round", description: JSON.stringify(summary) });
  return summary;
}

/**
 * Turn the bye rows of a Swiss round made by hand into the recorded round
 * (see `replayRound`), with one `PATCH …/rounds/n/pairings`. Returns the body.
 */
export async function pairAsRecorded(
  driver: TournamentDriver,
  ctx: AltbachContext,
  n: number,
  rows: readonly PairingData[],
): Promise<RawResponse> {
  const recorded = recordedRound(ctx.fixture, n);
  const rowOf = new Map(rows.map((r) => [r.whitePlayerId, r]));
  const kept = new Set<string>();
  const updates: { pairingId: string; whitePlayerId: string; blackPlayerId: string | null; boardNumber: number }[] = [];
  const additions: { whitePlayerId: string; blackPlayerId: string | null; boardNumber: number }[] = [];
  const seat = (white: string, black: string | null, boardNumber: number) => {
    const row = [white, black].map((id) => (id ? rowOf.get(id) : undefined)).find((r) => r && !kept.has(r.id));
    if (row) {
      kept.add(row.id);
      updates.push({ pairingId: row.id, whitePlayerId: white, blackPlayerId: black, boardNumber });
    } else {
      additions.push({ whitePlayerId: white, blackPlayerId: black, boardNumber });
    }
  };
  let maxBoard = 0;
  for (const g of [...recorded.games].sort((a, b) => a.board - b.board)) {
    seat(pid(ctx, g.white), pid(ctx, g.black), g.board);
    maxBoard = Math.max(maxBoard, g.board);
  }
  for (const bye of recorded.byes) {
    if (bye.result !== "BYE") {
      throw new Error(`${ctx.fixture.id} R${n}: ${bye.result} for ${bye.player} — only full-point byes are replayed`);
    }
    seat(pid(ctx, bye.player), null, ++maxBoard);
  }
  const deletions = rows.filter((r) => !kept.has(r.id)).map((r) => r.id);
  const res = await driver.rawRequest("PATCH", `/api/tournaments/${ctx.tournamentId}/rounds/${n}/pairings`, {
    updates,
    deletions,
    additions,
  });
  expect(res.status, `${ctx.fixture.id} R${n} pairing editor: ${JSON.stringify(res.body)}`).toBe(200);
  return res;
}

/**
 * Withdraw (`PATCH …/players/{id} { active: false }`) every fixture player
 * whose `withdrawnAfterRound` is `afterRound`; returns their keys.
 */
export async function applyWithdrawals(
  driver: TournamentDriver,
  ctx: AltbachContext,
  afterRound: number,
): Promise<string[]> {
  const keys = ctx.fixture.players.filter((p) => p.withdrawnAfterRound === afterRound).map((p) => p.key);
  for (const key of keys) {
    if (!ctx.playerIdByKey.has(key)) continue;
    await setActive(driver, ctx.tournamentId, "players", pid(ctx, key), false);
  }
  return keys;
}

/** Replay every recorded round with the withdrawals in between; returns the summaries. */
export async function replayAll(
  driver: TournamentDriver,
  ctx: AltbachContext,
  opts: ReplayOptions,
): Promise<ReplaySummary[]> {
  const out: ReplaySummary[] = [];
  for (const r of ctx.fixture.rounds) {
    out.push(await replayRound(driver, ctx, r.number, opts));
    await applyWithdrawals(driver, ctx, r.number);
  }
  return out;
}

// ─── Standings ────────────────────────────────────────────────────────────

/** One standings row as the arbiter GET answers it (fields the replay reads). */
export interface StandingsRow {
  rank: number;
  playerId?: string;
  name: string;
  score: number;
  tiebreaks?: Record<string, number>;
  [key: string]: unknown;
}

/**
 * The rows of `GET …/standings`: `rows` for Swiss, every group's
 * `standings.rows` for WAM (each tagged with `group`).
 */
export async function standingsRows(driver: TournamentDriver, tid: string): Promise<StandingsRow[]> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/standings`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const body = res.body as {
    rows?: StandingsRow[];
    groups?: { groupName: string; standings: { rows: StandingsRow[] } }[];
  };
  if (body.groups) return body.groups.flatMap((g) => g.standings.rows.map((r) => ({ ...r, group: g.groupName })));
  return body.rows ?? [];
}

/** Final score per fixture key, from the standings. */
export async function scoresByKey(driver: TournamentDriver, ctx: AltbachContext): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const r of await standingsRows(driver, ctx.tournamentId)) {
    out[r.playerId ? keyOf(ctx, r.playerId) : r.name] = r.score;
  }
  return out;
}

/** The fixture's expectation entry of the context's tournament. */
export function expectationOf(ctx: AltbachContext): AltbachExpectation {
  return loadExpectations()[ctx.fixture.id];
}

/** Final standings points per player equal `expectations.json` (forced mode). */
export async function expectScores(driver: TournamentDriver, ctx: AltbachContext): Promise<void> {
  const actual = await scoresByKey(driver, ctx);
  expect(actual, `${ctx.fixture.id}: final scores`).toEqual(expectationOf(ctx).scores);
}

// ─── Scores on every surface ──────────────────────────────────────────────

const CELL_POINTS: Record<string, number> = { "1": 1, "½": 0.5, "0": 0, "+": 1, "-": 0, "½ff": 0.5 };
const BYE_POINTS: Record<string, number> = { BYE: 1, HALF_POINT_BYE: 0.5, ZERO_POINT_BYE: 0 };

type ScoreRow = { playerId: string; score: number };

/** `rows` of an individual standings payload, or every group's rows (WAM). */
function payloadRows(data: { rows?: ScoreRow[]; groups?: { rows?: ScoreRow[]; standings?: { rows: ScoreRow[] } }[] }): ScoreRow[] {
  if (data.groups) return data.groups.flatMap((g) => g.rows ?? g.standings?.rows ?? []);
  return data.rows ?? [];
}

/** Points per starting rank from a TRF16 text (`001` lines, columns 81-84). */
export function trfPoints(trf: string): Map<number, number> {
  const out = new Map<number, number>();
  for (const line of trf.split("\n")) {
    if (!line.startsWith("001")) continue;
    out.set(Number(line.slice(4, 8)), Number(line.slice(80, 84)));
  }
  return out;
}

/**
 * The final score of every player (by fixture key) as each surface shows it:
 * the arbiter standings, the public `standings.json`, the kiosk standings
 * snapshot, the public `crosstable.json` total, the crosstable's cells summed
 * up plus the byes of the rounds, and (Swiss) the TRF points. Ranks may
 * differ between surfaces (known: open-issues-after-refactoring.md A4), the
 * points must not.
 */
export async function surfaceScores(
  driver: TournamentDriver,
  ctx: AltbachContext,
): Promise<Record<string, Record<string, number>>> {
  const byKey = (rows: ScoreRow[]) => Object.fromEntries(rows.map((r) => [keyOf(ctx, r.playerId), r.score]));
  const get = async (path: string) => {
    const res = await driver.rawRequest("GET", path);
    expect(res.status, `${path}: ${JSON.stringify(res.body).slice(0, 300)}`).toBe(200);
    return res.body;
  };
  const p = `/api/public/tournaments/${ctx.publicSlug}`;
  const out: Record<string, Record<string, number>> = {};
  out["standings"] = await scoresByKey(driver, ctx);
  out["public standings.json"] = byKey(payloadRows(((await get(`${p}/standings.json`)) as { data: never }).data));
  out["kiosk snapshot standings"] = byKey(payloadRows((await get(`${p}/snapshot/standings`)) as never));

  type CrossRow = { playerId: string; score: number; cells: ({ results: { score: string }[] } | null)[] };
  // A WAM with groups answers the `grouped` variant, one matrix per group
  // (063825bb, open-issues-after-refactoring.md A9 final review, finding 2).
  const crossData = ((await get(`${p}/crosstable.json`)) as {
    data: { rows?: CrossRow[]; groups?: { rows: CrossRow[] }[] };
  }).data;
  const cross = crossData.groups ? crossData.groups.flatMap((g) => g.rows) : (crossData.rows ?? []);
  out["public crosstable.json"] = byKey(cross);
  const byes = new Map<string, number>();
  for (const r of ctx.fixture.rounds) {
    for (const row of (await getRound(driver, ctx, r.number)).pairings ?? []) {
      if (row.blackPlayerId !== null) continue;
      const key = keyOf(ctx, row.whitePlayerId);
      byes.set(key, (byes.get(key) ?? 0) + (BYE_POINTS[row.result] ?? NaN));
    }
  }
  out["crosstable cells + byes"] = Object.fromEntries(
    cross.map((row) => {
      const key = keyOf(ctx, row.playerId);
      const games = row.cells
        .flatMap((c) => c?.results ?? [])
        .reduce((s, x) => s + (CELL_POINTS[x.score] ?? NaN), 0);
      return [key, games + (byes.get(key) ?? 0)];
    }),
  );

  if (ctx.fixture.type === "SWISS") {
    const trf = await driver.rawRequest("GET", `/api/tournaments/${ctx.tournamentId}/export/trf`);
    expect(trf.status).toBe(200);
    const points = trfPoints(String(trf.body));
    out["trf"] = Object.fromEntries(importOrder(ctx.fixture).map((pl, i) => [pl.key, points.get(i + 1) ?? NaN]));
  }
  return out;
}

// ─── Request tracking ─────────────────────────────────────────────────────

/** One request seen by `tracked`. */
export interface RequestRecord {
  method: string;
  path: string;
  status: number;
  ms: number;
  /** The first 300 characters of a ≥ 500 body. */
  body?: string;
}

/** A driver whose `rawRequest` calls are logged. */
export interface Tracked {
  driver: TournamentDriver;
  log: RequestRecord[];
  /** The logged requests that answered ≥ 500. */
  serverErrors(): RequestRecord[];
  /** Assert no logged request answered ≥ 500 (since `from`, an index into `log`). */
  expectNoServerErrors(from?: number): void;
}

/**
 * Wrap `driver` so every `rawRequest` is logged (the typed driver methods are
 * passed through; they throw on any non-2xx anyway). All helpers of this file
 * use `rawRequest`, so a scenario that runs on the wrapped driver can assert
 * at its end that no request answered ≥ 500.
 */
export function tracked(inner: TournamentDriver): Tracked {
  const log: RequestRecord[] = [];
  const driver = new Proxy(inner, {
    get(target, prop) {
      if (prop === "rawRequest") {
        return async (method: string, path: string, data?: unknown) => {
          const t0 = Date.now();
          const res = await target.rawRequest(method, path, data);
          const rec: RequestRecord = { method, path, status: res.status, ms: Date.now() - t0 };
          if (res.status >= 500) rec.body = JSON.stringify(res.body).slice(0, 300);
          log.push(rec);
          return res;
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const serverErrors = (from = 0) => log.slice(from).filter((r) => r.status >= 500);
  return {
    driver,
    log,
    serverErrors: () => serverErrors(),
    expectNoServerErrors: (from = 0) => {
      expect(serverErrors(from), "requests answered ≥ 500").toEqual([]);
    },
  };
}

/** Assert no request of `t` answered ≥ 500. */
export function noServerErrors(t: Tracked): void {
  t.expectNoServerErrors();
}

// ─── Shared arbiter (one per worker) ──────────────────────────────────────

/**
 * An ARBITER with its own request context, for state shared by the tests of
 * one file (`test.beforeAll(async ({ playwright }) => …)`): the same
 * registration as `fixtures/base.ts`, always the API driver. Dispose with
 * `dispose()` in `afterAll`.
 */
export async function sharedArbiter(
  playwright: PlaywrightWorkerArgs["playwright"],
): Promise<{ driver: TournamentDriver; email: string; dispose: () => Promise<void> }> {
  const baseURL = process.env.BASE_URL || "http://localhost:3000";
  const ctx: APIRequestContext = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { Accept: "application/json" },
  });
  const { ApiDriver } = await import("../drivers/api-driver");
  const driver = new ApiDriver(ctx, baseURL);
  const email = `${uniqueId()}@test.local`;
  await driver.registerUser(`User ${email}`, email, "Test123!");
  await promoteToArbiter(email);
  await driver.login(email, "Test123!");
  return { driver, email, dispose: () => ctx.dispose() };
}

// ─── Closing sweep ────────────────────────────────────────────────────────

/** How a probe's answer is judged. */
export type ProbeKind = "json" | "html" | "xlsx" | "text";

/** One probed URL. */
export interface Probe {
  name: string;
  path: string;
  kind: ProbeKind;
  /** "ok": 200 and well-formed; "lt500": any answer below 500 (e.g. a 400 for a report that does not apply). */
  expect: "ok" | "lt500";
}

/** One probe's outcome. */
export interface ProbeResult extends Probe {
  status: number;
  ms: number;
  contentType: string;
  bytes: number;
  /** Why the probe failed; absent when it passed. */
  problem?: string;
}

/** Options of `closingSweep`. */
export interface ClosingSweepOptions {
  /** Block codes with a `BLOCK_OVERRIDDEN` audit entry each must have (meta.block). */
  expectedOverrides?: string[];
  /** The event's public slug (adds the event hub probes; the id comes from `ctx.eventId`). */
  eventSlug?: string;
  /** Whether the tournament is public (default true): adds the public JSON / pages / kiosk probes. */
  public?: boolean;
  /** Further probes. */
  extra?: Probe[];
}

/** What `closingSweep` probed, also attached as `altbach-sweep-<id>.json`. */
export interface SweepSummary {
  tournamentId: string;
  probes: ProbeResult[];
  failures: ProbeResult[];
  /** `meta.block` of every BLOCK_OVERRIDDEN audit entry. */
  overrides: string[];
  trfPlayerLines: number;
  /** The 200 bodies of the text probes by probe name ("export trf", "export dwz"). */
  texts: Record<string, string>;
}

/** Excel report types of a Swiss / WAM tournament without FIDE rating (`isReportAvailable` + an Excel builder). */
export const EXCEL_REPORT_TYPES = [
  "starting-rank",
  "alphabetical",
  "pairings",
  "results",
  "standings",
  "standings-2col",
  "crosstable",
  "progress",
  "statistics",
  "arbiter-report",
  "player-cards",
];

/** HTML report views (`/tournaments/{id}/reports?type=`) of a Swiss / WAM tournament without FIDE rating. */
export const HTML_REPORT_TYPES = [
  "starting-rank",
  "alphabetical",
  "pairings",
  "results",
  "standings",
  "standings-2col",
  "crosstable",
  "progress",
  "statistics",
  "arbiter-report",
  "player-cards",
  "name-cards",
  "game-protocols",
  "prize-list",
];

/** The probes of `closingSweep` for this context (exported so specs can list them). */
export function sweepProbes(ctx: AltbachContext, opts: ClosingSweepOptions = {}): Probe[] {
  const id = ctx.tournamentId;
  const t = `/api/tournaments/${id}`;
  const probes: Probe[] = [
    { name: "tournament", path: t, kind: "json", expect: "ok" },
    { name: "players", path: `${t}/players`, kind: "json", expect: "ok" },
    { name: "standings", path: `${t}/standings`, kind: "json", expect: "ok" },
    { name: "prizes", path: `${t}/prizes`, kind: "json", expect: "ok" },
    { name: "readiness", path: `${t}/rounds/next/readiness`, kind: "json", expect: "ok" },
    // TRF16 is refused for WAM (400 "only individual Swiss and round robin").
    { name: "export trf", path: `${t}/export/trf`, kind: "text", expect: ctx.fixture.type === "SWISS" ? "ok" : "lt500" },
    { name: "export backup", path: `${t}/export/backup`, kind: "json", expect: "ok" },
    // DWZ: 400 when a player has no birth year (ssgt-kl3-7: A163) — the DSB format needs one.
    { name: "export dwz", path: `${t}/export/dwz`, kind: "text", expect: "lt500" },
    { name: "audit", path: `${t}/audit?limit=200`, kind: "json", expect: "ok" },
  ];
  for (const r of ctx.fixture.rounds) {
    probes.push({ name: `round ${r.number}`, path: `${t}/rounds/${r.number}`, kind: "json", expect: "ok" });
  }
  for (const type of EXCEL_REPORT_TYPES) {
    probes.push({ name: `excel ${type}`, path: `${t}/export/excel?type=${type}`, kind: "xlsx", expect: "ok" });
  }
  for (const type of HTML_REPORT_TYPES) {
    probes.push({ name: `report ${type}`, path: `/tournaments/${id}/reports?type=${type}`, kind: "html", expect: "ok" });
  }
  if (opts.public !== false && ctx.publicSlug) {
    const p = `/api/public/tournaments/${ctx.publicSlug}`;
    for (const f of ["tournament.json", "info.json", "players.json", "pairings.json", "standings.json", "crosstable.json", "schedule.json"]) {
      probes.push({ name: `public ${f}`, path: `${p}/${f}`, kind: "json", expect: "ok" });
    }
    for (const s of ["standings", "pairings", "crosstable", "latest"]) {
      probes.push({ name: `kiosk snapshot ${s}`, path: `${p}/snapshot/${s}`, kind: "json", expect: "ok" });
    }
    const page = `/public/tournaments/${ctx.publicSlug}`;
    probes.push({ name: "public page", path: page, kind: "html", expect: "ok" });
    for (const sub of ["pairings", "crosstable", "players"]) {
      probes.push({ name: `public page ${sub}`, path: `${page}/${sub}`, kind: "html", expect: "ok" });
    }
    probes.push({ name: "kiosk page", path: `/public/kiosk/${ctx.publicSlug}`, kind: "html", expect: "ok" });
  }
  if (ctx.eventId) {
    probes.push({ name: "event", path: `/api/events/${ctx.eventId}`, kind: "json", expect: "ok" });
  }
  if (opts.eventSlug) {
    probes.push({ name: "public event", path: `/api/public/events/${opts.eventSlug}`, kind: "json", expect: "ok" });
    probes.push({ name: "public event page", path: `/public/events/${opts.eventSlug}`, kind: "html", expect: "ok" });
  }
  return [...probes, ...(opts.extra ?? [])];
}

function judge(probe: Probe, res: RawResponse): string | undefined {
  if (res.status >= 500) return `status ${res.status}`;
  if (probe.expect === "lt500") return undefined;
  if (res.status !== 200) return `status ${res.status}: ${JSON.stringify(res.body).slice(0, 200)}`;
  const type = res.headers["content-type"] ?? "";
  switch (probe.kind) {
    case "json":
      if (typeof res.body !== "object" || res.body === null) return `not JSON (${type})`;
      return undefined;
    case "xlsx":
      if (!type.includes("spreadsheetml")) return `content-type ${type}`;
      if (typeof res.body !== "string" || !res.body.startsWith("PK")) return "not a zip (xlsx) body";
      return undefined;
    case "html":
      if (!type.includes("text/html")) return `content-type ${type}`;
      if (typeof res.body !== "string" || !res.body.includes("</html>")) return "no HTML document";
      return undefined;
    case "text":
      if (typeof res.body !== "string" || res.body.length === 0) return "empty body";
      return undefined;
  }
}

/** `meta.block` of every BLOCK_OVERRIDDEN entry of the tournament's audit trail (all pages). */
export async function overriddenBlocks(driver: TournamentDriver, tid: string): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 50; page++) {
    const q: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/audit?limit=200${q}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const body = res.body as { items: { type: string; payload: unknown }[]; nextCursor: string | null };
    for (const item of body.items) {
      if (item.type !== "BLOCK_OVERRIDDEN") continue;
      const payload = item.payload as { meta?: { block?: string }; block?: string } | null;
      out.push(payload?.meta?.block ?? payload?.block ?? "?");
    }
    cursor = body.nextCursor;
    if (!cursor) break;
  }
  return out.reverse();
}

/**
 * The common end of a scenario: probe every surface of the tournament (the
 * list is `sweepProbes`: arbiter JSON, rounds, TRF / backup / DWZ export,
 * every Excel report and HTML report view, the public JSON and pages, the
 * kiosk snapshots and page, the event hub, the audit trail). Every answer must
 * be < 500; an "ok" probe must be 200 and well-formed for its kind. A Swiss
 * TRF has one `001` line per player (`expectValidTrf`). With `expectedOverrides`,
 * each listed block has a BLOCK_OVERRIDDEN audit entry. The summary is
 * attached to the test; failures are asserted together at the end.
 */
export async function closingSweep(
  driver: TournamentDriver,
  ctx: AltbachContext,
  opts: ClosingSweepOptions = {},
): Promise<SweepSummary> {
  const probes: ProbeResult[] = [];
  let trf = "";
  const texts: Record<string, string> = {};
  for (const probe of sweepProbes(ctx, opts)) {
    const t0 = Date.now();
    const res = await driver.rawRequest("GET", probe.path);
    const body = typeof res.body === "string" ? res.body : JSON.stringify(res.body);
    const result: ProbeResult = {
      ...probe,
      status: res.status,
      ms: Date.now() - t0,
      contentType: res.headers["content-type"] ?? "",
      bytes: body?.length ?? 0,
    };
    const problem = judge(probe, res);
    if (problem) result.problem = problem;
    if (probe.name === "export trf" && typeof res.body === "string") trf = res.body;
    if (probe.kind === "text" && res.status === 200 && typeof res.body === "string") texts[probe.name] = res.body;
    probes.push(result);
  }
  const overrides = await overriddenBlocks(driver, ctx.tournamentId);
  const summary: SweepSummary = {
    tournamentId: ctx.tournamentId,
    probes,
    failures: probes.filter((p) => p.problem),
    overrides,
    trfPlayerLines: trf.split("\n").filter((l) => l.startsWith("001")).length,
    texts,
  };
  await test.info().attach(`altbach-sweep-${ctx.fixture.id}.json`, {
    body: JSON.stringify({ ...summary, texts: undefined }, null, 2),
    contentType: "application/json",
  });
  // Debugging aid: ALTBACH_SWEEP_DIR=<dir> also writes the summary there.
  if (process.env.ALTBACH_SWEEP_DIR) {
    writeFileSync(
      resolve(process.env.ALTBACH_SWEEP_DIR, `sweep-${ctx.fixture.id}-${ctx.tournamentId}.json`),
      JSON.stringify({ ...summary, texts: undefined }, null, 2),
    );
    for (const [name, text] of Object.entries(texts)) {
      const file = `${name.replace(/\W+/g, "-")}-${ctx.fixture.id}-${ctx.tournamentId}.txt`;
      writeFileSync(resolve(process.env.ALTBACH_SWEEP_DIR, file), text);
    }
  }
  expect(summary.failures.map((f) => `${f.name} ${f.path}: ${f.problem}`), `${ctx.fixture.id}: closing sweep`).toEqual([]);
  if (ctx.fixture.type === "SWISS") expectValidTrf(trf, ctx.playerIdByKey.size);
  for (const code of opts.expectedOverrides ?? []) {
    expect(overrides, `${ctx.fixture.id}: BLOCK_OVERRIDDEN ${code}`).toContain(code);
  }
  return summary;
}

// ─── Backup round trip ────────────────────────────────────────────────────

/** Standings as comparable rows: rank, name, score, tiebreaks (WAM: with the group). */
export async function comparableStandings(driver: TournamentDriver, tid: string) {
  return (await standingsRows(driver, tid)).map((r) => ({
    group: (r.group as string | undefined) ?? null,
    rank: r.rank,
    name: r.name,
    score: r.score,
    tiebreaks: r.tiebreaks ?? {},
  }));
}

/**
 * `GET …/export/backup` → `POST /api/tournaments/import` (a new tournament);
 * returns the new id and both standings (compared by the caller).
 */
export async function backupRoundTrip(driver: TournamentDriver, ctx: AltbachContext) {
  const backup = await driver.rawRequest("GET", `/api/tournaments/${ctx.tournamentId}/export/backup`);
  expect(backup.status).toBe(200);
  const imported = await driver.rawRequest("POST", "/api/tournaments/import", backup.body);
  expect(imported.status, JSON.stringify(imported.body)).toBe(201);
  const importedId = (imported.body as { id: string }).id;
  return {
    importedId,
    original: await comparableStandings(driver, ctx.tournamentId),
    copy: await comparableStandings(driver, importedId),
  };
}
