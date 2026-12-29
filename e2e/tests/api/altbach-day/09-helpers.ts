/**
 * Helpers of the concurrency scenario (09-concurrency): two arbiters of one
 * tournament acting at the same moment, and the invariants checked after
 * every race. Candidates for promotion to e2e/helpers: `addCollaborator`,
 * `expectStatusMatchesGames`, `expectStandingsMatchRows`, `race`.
 */
import { expect, test } from "@playwright/test";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import type { RawResponse } from "../../../helpers/blocks";
import { getUserIdByEmail } from "../../../helpers/db-admin";
import { keyOf, type AltbachContext } from "../../../helpers/altbach";
import { gamesOf, listPlayers, pointsFromRows, seated, startedRounds } from "./02-helpers";

/** `POST …/collaborators` — make `email` a collaborator (FULL by default), asserted 2xx. */
export async function addCollaborator(
  owner: TournamentDriver,
  tid: string,
  email: string,
  permission: "FULL" | "OPERATIONS" = "FULL",
): Promise<void> {
  const userId = await getUserIdByEmail(email);
  expect(userId, `user id of ${email}`).toBeTruthy();
  const res = await owner.rawRequest("POST", `/api/tournaments/${tid}/collaborators`, { userId, permission });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
}

/** Both requests at once; the answers in call order. */
export function race(...calls: (() => Promise<RawResponse>)[]): Promise<RawResponse[]> {
  return Promise.all(calls.map((c) => c()));
}

/**
 * Per-iteration head start (ms) of the first request of a race over the
 * second: the requests take very different times (an engine run against a
 * result write), so starting them at the same instant always lets the same
 * one win. Varying the head start lets either side land first.
 */
export const HEAD_START = [0, 40, 250, 700, 1500];

/** `first` now, `second` after `delayMs`; the answers in that order. */
export async function staggered(
  delayMs: number,
  first: () => Promise<RawResponse>,
  second: () => Promise<RawResponse>,
): Promise<RawResponse[]> {
  return Promise.all([first(), new Promise<void>((r) => setTimeout(r, delayMs)).then(second)]);
}

/** A short form of an answer for annotations and messages. */
export function brief(res: RawResponse): string {
  const body = res.body as { code?: string; block?: { code?: string }; error?: string } | null;
  const code = body && typeof body === "object" ? (body.block?.code ?? body.code ?? body.error ?? "") : "";
  return `${res.status}${code ? ` ${String(code).slice(0, 80)}` : ""}`;
}

/** Count of each outcome, for the annotation of a repeated race. */
export class Outcomes {
  private counts = new Map<string, number>();
  add(label: string): void {
    this.counts.set(label, (this.counts.get(label) ?? 0) + 1);
  }
  annotate(type: string): void {
    test.info().annotations.push({ type, description: JSON.stringify(Object.fromEntries(this.counts)) });
  }
}

/**
 * The round status the games imply: PAIRED without any result, COMPLETED
 * when every game has one, IN_PROGRESS in between. Bye rows carry their
 * result from the start and do not count.
 */
export function expectedStatus(round: RoundData): string {
  const games = gamesOf(round);
  const decided = games.filter((g) => g.result !== "NOT_PLAYED").length;
  if (games.length > 0 && decided === games.length) return "COMPLETED";
  if (decided === 0) return "PAIRED";
  return "IN_PROGRESS";
}

/** Every started round's status matches its games; nobody is seated twice in a round. */
export function expectRoundsConsistent(ctx: AltbachContext, rounds: readonly RoundData[], label: string): void {
  for (const r of rounds) {
    expect(r.status, `${label}: R${r.roundNumber} status vs its games`).toBe(expectedStatus(r));
    const ids = seated(r);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i).map((id) => keyOf(ctx, id));
    expect(dupes, `${label}: R${r.roundNumber} seated twice`).toEqual([]);
  }
  const numbers = rounds.map((r) => r.roundNumber);
  expect(numbers, `${label}: round numbers contiguous`).toEqual(numbers.map((_, i) => i + 1));
}

/** The arbiter standings per player equal the points of the round rows (games + byes). */
export async function expectStandingsMatchRows(
  driver: TournamentDriver,
  ctx: AltbachContext,
  rounds: readonly RoundData[],
  label: string,
): Promise<void> {
  const players = await listPlayers(driver, ctx.tournamentId);
  const fromRows = pointsFromRows(rounds, players.map((p) => p.id));
  const res = await driver.rawRequest("GET", `/api/tournaments/${ctx.tournamentId}/standings`);
  expect(res.status).toBe(200);
  const rows = (res.body as { rows: { playerId: string; score: number }[] }).rows;
  const standings = Object.fromEntries(rows.map((r) => [keyOf(ctx, r.playerId), r.score]));
  const truth = Object.fromEntries([...fromRows].map(([id, pts]) => [keyOf(ctx, id), pts]));
  expect(standings, `${label}: standings vs round rows`).toEqual(truth);
}

/** All invariants after a race: rounds consistent, standings = rows. Returns the rounds. */
export async function invariants(driver: TournamentDriver, ctx: AltbachContext, label: string): Promise<RoundData[]> {
  const rounds = await startedRounds(driver, ctx.tournamentId);
  expectRoundsConsistent(ctx, rounds, label);
  await expectStandingsMatchRows(driver, ctx, rounds, label);
  return rounds;
}
