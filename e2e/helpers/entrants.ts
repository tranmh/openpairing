/**
 * Entrants after the start (docs/plans/arbiter-flexibility.md, Phase 4):
 * withdraw / reinstate a player or team, the missed rounds of a late entrant,
 * and moving players between the tournaments of one event.
 */
import { expect } from "@playwright/test";
import type { TournamentDriver } from "../drivers/tournament-driver";
import type { RawResponse } from "./blocks";

/** The route segment of an entrant: a player or a team. */
export type EntrantKind = "players" | "teams";

/** `PATCH …/{players|teams}/{id} { active }` — withdraw (false) or reinstate (true), asserted 200. */
export async function setActive(
  driver: TournamentDriver,
  tid: string,
  kind: EntrantKind,
  id: string,
  active: boolean,
): Promise<unknown> {
  const res = await driver.rawRequest("PATCH", `/api/tournaments/${tid}/${kind}/${id}`, { active });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

/** One missed round of a late entrant: the result it scores (null removes it on an edit). */
export interface MissedRound {
  roundNumber: number;
  result: string | null;
}

/** The same `result` for each of `rounds`: `missedRounds("BYE", 1, 2)`. */
export function missedRounds(result: string, ...rounds: number[]): MissedRound[] {
  return rounds.map((roundNumber) => ({ roundNumber, result }));
}

/** The body of the missed-rounds PUT (plus `acknowledge` / `breakGlass` for FIDE mode). */
export interface MissedRoundsBody {
  missedRounds: MissedRound[];
  [key: string]: unknown;
}

/** `PUT …/{players|teams}/{id}/missed-rounds` — edit a late entrant's missed rounds; not asserted. */
export function putMissedRounds(
  driver: TournamentDriver,
  tid: string,
  id: string,
  body: MissedRoundsBody,
  opts: { kind?: EntrantKind } = {},
): Promise<RawResponse> {
  return driver.rawRequest("PUT", `/api/tournaments/${tid}/${opts.kind ?? "players"}/${id}/missed-rounds`, body);
}

/** The 200 answer of a player move. */
export interface MoveBody {
  count: number;
  phase: string;
  moves: { sourcePlayerId: string; targetPlayerId: string; mode: string }[];
  notice?: { code: string };
}

/**
 * `POST /api/tournaments/{from}/players/move` — move players to `to` (a
 * tournament of the same event); `extra` adds `acknowledge`, `missedRounds`,
 * … Not asserted (a started side answers an explained 409).
 */
export function movePlayers(
  driver: TournamentDriver,
  from: string,
  to: string,
  playerIds: string[],
  extra: Record<string, unknown> = {},
): Promise<RawResponse> {
  return driver.rawRequest("POST", `/api/tournaments/${from}/players/move`, {
    destinationTournamentId: to,
    playerIds,
    ...extra,
  });
}

/** A move answered 200; returns its body. */
export function expectMoved(res: RawResponse): MoveBody {
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as MoveBody;
}
