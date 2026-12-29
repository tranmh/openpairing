/**
 * Test copies and random results (docs/plans/arbiter-flexibility.md, Phase 6):
 * copy a tournament as a test copy with its rounds, fill a round with seeded
 * random results, play a copy to its end. Every request of `playToTheEnd`
 * (and of `roundStatuses`) is asserted to be no 5xx.
 */
import { expect } from "@playwright/test";
import type { TournamentDriver } from "../drivers/tournament-driver";
import type { RawResponse } from "./blocks";

/** `rawRequest` asserted to answer below 500. */
async function call(driver: TournamentDriver, method: string, path: string, body?: unknown): Promise<RawResponse> {
  const res = await driver.rawRequest(method, path, body);
  expect(res.status, `${method} ${path}: ${JSON.stringify(res.body)}`).toBeLessThan(500);
  return res;
}

/** `POST …/copy { test: true, withRounds: true }`, asserted 201 and a test copy; returns the copy's id. */
export async function testCopyWithRounds(driver: TournamentDriver, tid: string): Promise<string> {
  const res = await call(driver, "POST", `/api/tournaments/${tid}/copy`, { test: true, withRounds: true });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  expect(res.body).toMatchObject({ isTestCopy: true });
  return (res.body as { id: string }).id;
}

/** Options of `fillRandom`. */
export interface FillRandomOptions {
  /** The random seed (the answer echoes the one used). */
  seed?: number;
  /** Raw query text (e.g. `"?ack=X"`), appended as is. */
  query?: string;
  /** Further body members (e.g. `overwrite`, `acknowledge`). */
  body?: Record<string, unknown>;
}

/** `POST …/rounds/{n}/fill-random` — seeded random results (test copies only); not asserted. */
export function fillRandom(
  driver: TournamentDriver,
  tid: string,
  roundNumber: number,
  opts: FillRandomOptions = {},
): Promise<RawResponse> {
  return call(driver, "POST", `/api/tournaments/${tid}/rounds/${roundNumber}/fill-random${opts.query ?? ""}`, {
    ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
    ...opts.body,
  });
}

/** Status of every round, by number (rounds are numbered 1…n without gaps, at most 40). */
export async function roundStatuses(driver: TournamentDriver, tid: string): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  for (let n = 1; n <= 40; n++) {
    const res = await call(driver, "GET", `/api/tournaments/${tid}/rounds/${n}`);
    if (res.status === 404) break;
    expect(res.status).toBe(200);
    out.set(n, (res.body as { status: string }).status);
  }
  return out;
}

/** Options of `playToTheEnd`. */
export interface PlayToTheEndOptions {
  /** The seed of round `n`'s fill; default `100 + n`. */
  seed?: (roundNumber: number) => number;
  /** How many fill-and-pair passes before giving up; default 20. */
  maxPasses?: number;
}

/**
 * Fill every open (PAIRED / IN_PROGRESS) round with random results, pair the
 * next, until a POST is refused; returns that refusal (e.g. 409
 * TOURNAMENT_COMPLETED). Throws when the tournament never ends.
 */
export async function playToTheEnd(
  driver: TournamentDriver,
  tid: string,
  opts: PlayToTheEndOptions = {},
): Promise<RawResponse> {
  const seed = opts.seed ?? ((n: number) => 100 + n);
  for (let i = 0; i < (opts.maxPasses ?? 20); i++) {
    for (const [n, status] of await roundStatuses(driver, tid)) {
      if (status !== "PAIRED" && status !== "IN_PROGRESS") continue;
      const fill = await fillRandom(driver, tid, n, { seed: seed(n) });
      expect(fill.status, JSON.stringify(fill.body)).toBe(200);
      expect(typeof (fill.body as { seed: number }).seed).toBe("number");
    }
    const next = await call(driver, "POST", `/api/tournaments/${tid}/rounds`);
    if (next.status >= 300) return next;
  }
  throw new Error("the tournament never ended");
}
