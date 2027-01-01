/**
 * Result entry of a round of encounters (docs/plans/swiss-encounters.md):
 * turns the entries of the rounds PATCH — one per single game — into the row
 * writes, and refuses what the encounter's rules do not allow. Pure.
 *
 * An encounter is entered game by game (`game`, from 1). An entry without
 * `game` for an encounter, or with one for an ordinary pairing, is refused: a
 * client that does not know the round's shape must not decide an encounter.
 */
import type { GameResult } from "@/generated/prisma/client";
import type { EncounterConfig } from "@/lib/encounter/config";
import { encounterState, enterEncounterGame, type EncounterEntryError, type StoredGame } from "@/lib/encounter/games";
import { classifyChanges, type ClassifiedChange } from "./validate";

/** One entry of the request. */
export interface ResultEntry {
  pairingId: string;
  result: GameResult;
  /** Encounters: which single game, from 1. */
  game?: number;
}

/** One row write (`applyIndividualResults`). */
export interface ResultWrite {
  pairingId: string;
  result: GameResult;
  /** Encounters only: the single games after the entry (null: all cleared). */
  encounterResults?: StoredGame[] | null;
}

export type EncounterResultError =
  | EncounterEntryError
  | { code: "encounterGameRequired"; params?: undefined }
  | { code: "encounterNotPlayedHere"; params?: undefined };

/** A change of the audit entry; `game` only for an encounter's single game. */
export type ResultEntryChange = ClassifiedChange & { game?: number };

export interface PlannedEntry {
  ok: true;
  writes: ResultWrite[];
  overrideCount: number;
  changes: ResultEntryChange[];
}

/**
 * Plan the writes of a request on the rows as read. `config` is the round's
 * encounter rules, null for a round of ordinary games (each entry is then
 * written as it is). Several games of one encounter in one request are
 * entered one after the other and written once.
 */
export function planResultEntries(
  rows: readonly { id: string; result: GameResult; encounterResults?: unknown }[],
  entries: readonly ResultEntry[],
  config: EncounterConfig | null,
): PlannedEntry | { ok: false; error: EncounterResultError } {
  if (!config) {
    if (entries.some((e) => e.game !== undefined)) return { ok: false, error: { code: "encounterNotPlayedHere" } };
    const classified = classifyChanges(
      new Map(rows.map((r) => [r.id, r.result] as const)),
      entries.map((e) => ({ id: e.pairingId, result: e.result })),
    );
    return { ok: true, writes: entries.map(({ pairingId, result }) => ({ pairingId, result })), ...classified };
  }

  const stored = new Map<string, unknown>(rows.map((r) => [r.id, r.encounterResults]));
  const writes = new Map<string, ResultWrite>();
  const changes: ResultEntryChange[] = [];
  let overrideCount = 0;
  for (const { pairingId, game, result } of entries) {
    if (game === undefined) return { ok: false, error: { code: "encounterGameRequired" } };
    const current = stored.get(pairingId);
    const entered = enterEncounterGame(current, game, result, config);
    if (!entered.ok) return entered;
    const classified = classifyChanges(
      new Map([[pairingId, encounterState(current, config).games[game - 1]]]),
      [{ id: pairingId, result }],
    );
    overrideCount += classified.overrideCount;
    changes.push({ ...classified.changes[0], game });
    stored.set(pairingId, entered.results);
    writes.set(pairingId, { pairingId, result: entered.state.result, encounterResults: entered.results });
  }
  return { ok: true, writes: [...writes.values()], overrideCount, changes };
}
