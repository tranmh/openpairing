/**
 * Helpers of the Altbach day scenario 08 (rehearsal and undo): a tournament's
 * state in a comparable, id-free shape (a restore and a test copy recreate
 * every player with a new id), the backup export without its timestamp, and
 * the delete call. Candidates for promotion to `e2e/helpers/`.
 */
import { expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { comparableStandings } from "../../../helpers/altbach";
import { existingRounds, playerRows } from "./04-helpers";

/** Rounds by player NAME (ids differ between a tournament, its copies and its restores). */
export async function roundsByName(driver: TournamentDriver, tid: string) {
  const names = new Map((await playerRows(driver, tid)).map((p) => [p.id, p.name]));
  return (await existingRounds(driver, tid)).map((r) => ({
    round: r.roundNumber,
    status: r.status,
    games: (r.pairings ?? [])
      .map((p) => ({
        board: p.boardNumber,
        white: names.get(p.whitePlayerId) ?? p.whitePlayerId,
        black: p.blackPlayerId ? (names.get(p.blackPlayerId) ?? p.blackPlayerId) : null,
        result: p.result,
      }))
      .sort((a, b) => a.board - b.board || a.white.localeCompare(b.white)),
  }));
}

/** Players by name: starting rank and active flag, in starting order. */
export async function playersByName(driver: TournamentDriver, tid: string) {
  return (await playerRows(driver, tid))
    .map((p) => ({ name: p.name, startingRank: p.startingRank, active: p.active }))
    .sort((a, b) => a.startingRank - b.startingRank);
}

/** What an arbiter compares after an undo: rounds, results, players, standings (all by name). */
export async function playState(driver: TournamentDriver, tid: string) {
  return {
    players: await playersByName(driver, tid),
    rounds: await roundsByName(driver, tid),
    standings: await comparableStandings(driver, tid),
  };
}

/** The tournament row fields a restore must keep (event, slug, visibility, flags). */
export async function identityOf(driver: TournamentDriver, tid: string) {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}`);
  expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
  const t = res.body as Record<string, unknown>;
  return {
    name: t.name,
    type: t.type,
    status: t.status,
    eventId: t.eventId ?? null,
    publicSlug: t.publicSlug,
    visibility: t.visibility,
    isTestCopy: t.isTestCopy,
    testCopyOfId: t.testCopyOfId ?? null,
  };
}

/** `GET …/export/backup` without `exportedAt` (the export is otherwise deterministic). */
export async function backupExport(driver: TournamentDriver, tid: string): Promise<Record<string, unknown>> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${tid}/export/backup`);
  expect(res.status).toBe(200);
  const body = structuredClone(res.body) as Record<string, unknown>;
  delete body.exportedAt;
  return body;
}

/** `DELETE /api/tournaments/{id}?confirmSlug=…`, asserted 200. */
export async function deleteTournament(driver: TournamentDriver, tid: string): Promise<void> {
  const slug = ((await driver.rawRequest("GET", `/api/tournaments/${tid}`)).body as { publicSlug: string }).publicSlug;
  const res = await driver.rawRequest("DELETE", `/api/tournaments/${tid}?confirmSlug=${encodeURIComponent(slug)}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/** The settings PUT with the whole form (as the settings page sends it) plus `patch`. */
export async function putSettings(driver: TournamentDriver, tid: string, patch: Record<string, unknown>) {
  const current = (await driver.rawRequest("GET", `/api/tournaments/${tid}`)).body as Record<string, unknown>;
  const form = Object.fromEntries(Object.entries(current).filter(([, v]) => v !== null));
  return driver.rawRequest("PUT", `/api/tournaments/${tid}`, { ...form, ...patch });
}
