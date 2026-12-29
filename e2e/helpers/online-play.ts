/**
 * Online play (docs/plans/online-play.md): tournaments with `onlinePlay` on,
 * players with a portal session, the arbiter's start / controls, and the
 * player routes under /api/public/tournaments/[slugOrId]/online.
 *
 * Player and anonymous calls go through Node's `fetch` with an explicit
 * cookie header (never the Playwright `request` fixture: its cookie jar holds
 * the arbiter's login, and the online routes also resolve a signed-in user).
 */
import { expect } from "@playwright/test";
import type { PlayerData, RoundData, TournamentDriver } from "../drivers/tournament-driver";
import { signPortalCookie } from "../drivers/api-portal-driver";
import { TournamentBuilder } from "../data/tournament-builder";
import { generatePlayers } from "../data/player-builder";
import { generateTeams } from "../data/team-builder";
import { uniqueId, uniqueSlug } from "./unique-id";

export const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

/** Scholar's mate: White mates on move 4. */
export const SCHOLARS_MATE = ["e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"];

export interface OnlineGameView {
  id: string;
  version: number;
  status: "ACTIVE" | "PAUSED" | "FINISHED" | "ABORTED";
  moves: string[];
  whiteMs: number;
  blackMs: number;
  turnStartedAt: number | null;
  drawOfferBy: "WHITE" | "BLACK" | null;
  termination: string | null;
  result: string | null;
  roundNumber: number;
  boardNumber: number;
  white: string;
  black: string;
  chess960: boolean;
}

export interface Answer<T = Record<string, unknown>> {
  status: number;
  body: T;
  text: string;
  headers: Headers;
}

/** A visitor of the public routes: a player's portal session, or anonymous (no cookie). */
export class Visitor {
  constructor(
    readonly slug: string,
    readonly cookie: string | null,
    readonly label: string,
    /** Where the server is reached (default BASE_URL; the binary's LAN address in its LAN pass). */
    readonly base: string = BASE_URL,
  ) {}

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Accept: "application/json",
      // As the page sends it: Node's fetch looks like a browser (Sec-Fetch-Mode), and the offline binary
      // refuses a browser-like request with a cookie but without Origin (Phase 4 same-origin rule).
      Origin: this.base,
      ...(this.cookie ? { cookie: this.cookie } : {}),
      ...extra,
    };
  }

  async raw<T = Record<string, unknown>>(method: string, path: string, data?: unknown): Promise<Answer<T>> {
    const url = path.startsWith("/") ? `${this.base}${path}` : `${this.base}/api/public/tournaments/${this.slug}/${path}`;
    const res = await fetch(url, {
      method,
      headers: this.headers(data !== undefined ? { "Content-Type": "application/json" } : {}),
      body: data === undefined ? undefined : typeof data === "string" ? data : JSON.stringify(data),
    });
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* not JSON (PGN, empty) */
    }
    return { status: res.status, body: body as T, text, headers: res.headers };
  }

  mine() {
    return this.raw<{ games: { id: string; roundNumber: number; boardNumber: number; seat: string | null; status: string; result: string | null }[] }>(
      "GET",
      "online/mine",
    );
  }

  game(gameId: string) {
    return this.raw<{ game: OnlineGameView; seat: string | null; chatEnabled: boolean; code?: string }>("GET", `online/games/${gameId}`);
  }

  move(gameId: string, uci: unknown) {
    return this.raw<{ game: OnlineGameView; code?: string; error?: string }>("POST", `online/games/${gameId}/move`, { uci });
  }

  action(gameId: string, action: string) {
    return this.raw<{ game: OnlineGameView; code?: string }>("POST", `online/games/${gameId}/action`, { action });
  }

  chat(gameId: string) {
    return this.raw<{ messages: { id: string; sender: string; text: string }[]; code?: string }>("GET", `online/games/${gameId}/chat`);
  }

  say(gameId: string, text: string) {
    return this.raw<{ message: { id: string; sender: string; text: string }; code?: string }>("POST", `online/games/${gameId}/chat`, { text });
  }

  pgn(gameId: string) {
    return this.raw("GET", `online/games/${gameId}/pgn`);
  }

  /** Opens the SSE stream with a raw streaming request. */
  async openStream(gameId: string): Promise<SseReader> {
    const controller = new AbortController();
    const res = await fetch(`${this.base}/api/public/tournaments/${this.slug}/online/games/${gameId}/stream`, {
      headers: { Accept: "text/event-stream", ...(this.cookie ? { cookie: this.cookie } : {}) },
      signal: controller.signal,
    });
    return new SseReader(res, controller);
  }
}

export interface SseEvent {
  event: string;
  data: unknown;
}

/** Reads `event:` / `data:` frames off a fetch body. */
export class SseReader {
  private buffer = "";
  private reader: ReadableStreamDefaultReader<Uint8Array> | null;
  private decoder = new TextDecoder();
  readonly events: SseEvent[] = [];

  constructor(
    readonly response: Response,
    private controller: AbortController,
  ) {
    this.reader = response.body ? response.body.getReader() : null;
  }

  get status(): number {
    return this.response.status;
  }

  private drainFrames(): void {
    let index: number;
    while ((index = this.buffer.indexOf("\n\n")) >= 0) {
      const frame = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 2);
      let event = "message";
      const data: string[] = [];
      for (const line of frame.split("\n")) {
        if (line.startsWith(":")) continue; // heartbeat comment
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (data.length === 0) continue;
      let parsed: unknown = data.join("\n");
      try {
        parsed = JSON.parse(parsed as string);
      } catch {
        /* keep text */
      }
      this.events.push({ event, data: parsed });
    }
  }

  /** Reads until an event matching `match` arrived (searching the ones read so far first). */
  async waitFor(match: (e: SseEvent) => boolean, timeoutMs = 10_000): Promise<SseEvent> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = this.events.find(match);
      if (found) return found;
      if (!this.reader) throw new Error("SSE response has no body");
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error(`SSE: no matching event within ${timeoutMs} ms; got ${JSON.stringify(this.events)}`);
      const chunk = await Promise.race([
        this.reader.read(),
        new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), remaining)),
      ]);
      if (chunk === "timeout") continue;
      if (chunk.done) throw new Error(`SSE stream ended; got ${JSON.stringify(this.events)}`);
      this.buffer += this.decoder.decode(chunk.value, { stream: true });
      this.drainFrames();
    }
  }

  close(): void {
    this.controller.abort();
    this.reader?.cancel().catch(() => {});
  }
}

/** The portal cookie of a player (the magic-link cookie, signed as the server signs it). */
export function portalCookie(tournamentId: string, email: string): string {
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const value = signPortalCookie({ email: email.toLowerCase().trim(), expires });
  return `__portal_${tournamentId}=${encodeURIComponent(value)}`;
}

export interface OnlineTournament {
  id: string;
  slug: string;
  players: PlayerData[];
  /** email by player id */
  emails: Map<string, string>;
  visitor(playerId: string): Visitor;
  anonymous(): Visitor;
}

export interface OnlineTournamentOptions {
  /** A builder with the type already chosen (default: Swiss, 3 rounds). */
  builder?: TournamentBuilder;
  players?: number;
  onlinePlay?: boolean;
  baseMinutes?: number;
  incrementSeconds?: number;
  chat?: boolean;
  /** Team tournaments: teams of `boards` players each (players = teams × boards). */
  teams?: { count: number; boards: number };
  extra?: Record<string, unknown>;
}

/** A published tournament with online play (by default) and players with emails. */
export async function createOnlineTournament(
  driver: TournamentDriver,
  opts: OnlineTournamentOptions = {},
): Promise<OnlineTournament> {
  const slug = uniqueSlug("online");
  const builder = (opts.builder ?? new TournamentBuilder().swiss().withRounds(3)).withPublicSlug(slug);
  const created = await driver.createTournament({
    ...builder.build(),
    onlinePlay: opts.onlinePlay ?? true,
    onlineBaseMinutes: opts.baseMinutes ?? 5,
    onlineIncrementSeconds: opts.incrementSeconds ?? 0,
    onlineChatEnabled: opts.chat ?? true,
    ...(opts.extra ?? {}),
  });
  const count = opts.teams ? opts.teams.count * opts.teams.boards : (opts.players ?? 4);
  const tag = uniqueId();
  const rows = generatePlayers(count).map((p, i) => ({ ...p, email: `online-${tag}-${i + 1}@e2e-test.local` }));
  await driver.addPlayersBulk(created.id, rows);
  const players = (await driver.getPlayers(created.id)).sort((a, b) => a.startingRank - b.startingRank);
  const emails = new Map(players.map((p) => [p.id, String(p.email)]));
  if (opts.teams) {
    for (const setup of generateTeams(opts.teams.count, opts.teams.boards, players)) {
      const team = await driver.createTeam(created.id, { name: setup.name, shortName: setup.shortName });
      await driver.assignMembers(created.id, team.id, setup.memberAssignments);
    }
  }
  const tournament: OnlineTournament = {
    id: created.id,
    slug,
    players,
    emails,
    visitor(playerId: string) {
      const email = emails.get(playerId);
      if (!email) throw new Error(`no email for player ${playerId}`);
      return new Visitor(slug, portalCookie(created.id, email), email);
    },
    anonymous() {
      return new Visitor(slug, null, "anonymous");
    },
  };
  return tournament;
}

/** `POST …/online/rounds/[n]/start` as the arbiter. */
export function startRound(driver: TournamentDriver, tid: string, roundNumber: number, body?: Record<string, unknown>) {
  return driver.rawRequest("POST", `/api/tournaments/${tid}/online/rounds/${roundNumber}/start`, body ?? {});
}

/** Starts the round and asserts the number of games started. */
export async function startRoundOk(driver: TournamentDriver, tid: string, roundNumber: number, expected?: number): Promise<number> {
  const res = await startRound(driver, tid, roundNumber);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const started = (res.body as { started: number }).started;
  if (expected !== undefined) expect(started).toBe(expected);
  return started;
}

export interface ArbiterGame extends OnlineGameView {
  settled: boolean;
}

/** `GET /api/tournaments/[id]/online`. */
export async function arbiterOverview(driver: TournamentDriver, tid: string) {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/online`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { rounds: { roundNumber: number; status: string; startable: number }[]; games: ArbiterGame[] };
}

/** `PATCH /api/tournaments/[id]/online/games/[gameId]`. */
export function control(driver: TournamentDriver, tid: string, gameId: string, body: Record<string, unknown>) {
  return driver.rawRequest("PATCH", `/api/tournaments/${tid}/online/games/${gameId}`, body);
}

/** One board of an individual round: its pairing, its game and the two seats. */
export interface Board {
  pairingId: string;
  whiteId: string;
  blackId: string;
  white: Visitor;
  black: Visitor;
  gameId: string;
}

/** The boards of a started individual round, with their game ids (by White's "mine"). */
export async function boardsOf(driver: TournamentDriver, t: OnlineTournament, round: RoundData | number): Promise<Board[]> {
  const r = typeof round === "number" ? await driver.getRound(t.id, round) : round;
  const games = (await arbiterOverview(driver, t.id)).games.filter((g) => g.roundNumber === r.roundNumber);
  const out: Board[] = [];
  for (const p of r.pairings ?? []) {
    if (!p.blackPlayerId) continue;
    const game = games.find((g) => g.boardNumber === p.boardNumber && g.status !== "ABORTED") ?? games.find((g) => g.boardNumber === p.boardNumber);
    out.push({
      pairingId: p.id,
      whiteId: p.whitePlayerId,
      blackId: p.blackPlayerId,
      white: t.visitor(p.whitePlayerId),
      black: t.visitor(p.blackPlayerId),
      gameId: game?.id ?? "",
    });
  }
  return out;
}

/** Plays `moves` alternately from White and Black; asserts each 200 and returns the last game. */
export async function playLine(white: Visitor, black: Visitor, gameId: string, moves: string[]): Promise<OnlineGameView> {
  let last: OnlineGameView | null = null;
  for (let i = 0; i < moves.length; i++) {
    const side = i % 2 === 0 ? white : black;
    const res = await side.move(gameId, moves[i]);
    expect(res.status, `${moves[i]} by ${side.label}: ${res.text}`).toBe(200);
    last = res.body.game;
  }
  if (!last) throw new Error("no moves played");
  return last;
}

/** Polls `fn` until it returns a truthy value (or times out). */
export async function pollUntil<T>(fn: () => Promise<T | null | undefined | false>, timeoutMs = 10_000, everyMs = 250): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`pollUntil: timed out after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, everyMs));
  }
}

/** The result of a pairing in the arbiter's round GET. */
export async function pairingResult(driver: TournamentDriver, tid: string, roundNumber: number, pairingId: string): Promise<string | undefined> {
  const round = await driver.getRound(tid, roundNumber);
  return round.pairings?.find((p) => p.id === pairingId)?.result;
}
