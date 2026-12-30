/**
 * "Pair the rest automatically" (Swiss individual) — pure selection + board
 * assembly for `POST /rounds/[n]/regenerate { keepPaired: true }`.
 *
 * The arbiter pairs some boards of a PAIRED round by hand (typically a manual
 * round, where every player starts on their own single-seat row), then lets
 * the engine pair everybody else — the Swiss-Chess "automatisch fortsetzen"
 * workflow.
 *
 * - Kept: every row with both seats filled, plus single-seat rows of players
 *   in the round's ExcludedRound set (requested byes).
 * - Paired by the engine: every other active player — whether they sit on a
 *   single-seat row or are missing from the round entirely (e.g. added after
 *   the round was created).
 * - Players on kept rows ("held") reach the engine as inactive so the TRF
 *   writes a "Z" for the round, exactly like excluded players: their history
 *   still shapes everyone else's score groups, but they are never re-paired.
 *
 * No I/O; the route does the DB reads/writes.
 */
import { hasEncounterGames } from "@/lib/encounter/games";
import { orderPairingsForDisplay } from "./board-order";

/** Bye results — on a single-seat row they are the bye itself. */
const BYE_RESULTS: ReadonlySet<string> = new Set(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"]);

/**
 * True when `result` is a decided GAME result (win/draw/forfeit). NOT_PLAYED
 * and the bye results are not: a bye result on a two-seat row is the manual
 * round's placeholder that survived the editor turning the bye row into a
 * game, not something an arbiter entered.
 */
export function isEnteredGameResult(result: string): boolean {
  return result !== "NOT_PLAYED" && !BYE_RESULTS.has(result);
}

export interface KeepPairedRow {
  id: string;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  /** The single games of an encounter (its `result` stays NOT_PLAYED until it is over). */
  encounterResults?: unknown;
}

export interface KeepPairedSelectionInput {
  /** Every pairing row of the round, in board order. */
  pairings: readonly KeepPairedRow[];
  /** Active (non-withdrawn) players, starting-rank ascending. */
  activePlayerIds: readonly string[];
  /** The round's ExcludedRound players (requested byes / arbiter exclusions). */
  excludedPlayerIds: ReadonlySet<string>;
}

export type KeepPairedSelection =
  | {
      ok: true;
      /** Rows that survive, in their current board order. */
      keptRows: KeepPairedRow[];
      /** Rows to delete before the engine's pairings are inserted. */
      removedRowIds: string[];
      /** Players seated on kept rows — inactive for the engine. */
      heldPlayerIds: Set<string>;
      /** Players the engine pairs, starting-rank ascending. */
      toPairPlayerIds: string[];
      /** Excluded players with no row at all — they get a new requested-bye row. */
      requestedByePlayerIds: string[];
    }
  | { ok: false; reason: "RESULT_ENTERED"; pairingId: string }
  | { ok: false; reason: "TOO_FEW_TO_PAIR"; unpairedCount: number };

export function selectKeepPaired(input: KeepPairedSelectionInput): KeepPairedSelection {
  const { pairings, activePlayerIds, excludedPlayerIds } = input;

  for (const p of pairings) {
    if (p.blackPlayerId !== null && (isEnteredGameResult(p.result) || hasEncounterGames(p))) {
      return { ok: false, reason: "RESULT_ENTERED", pairingId: p.id };
    }
  }

  const keptRows: KeepPairedRow[] = [];
  const removedRowIds: string[] = [];
  const heldPlayerIds = new Set<string>();
  // Full boards first so a player who (inconsistently) also sits on a bye row
  // is held by the board, and the stray bye row is dropped below.
  for (const p of pairings) {
    if (p.blackPlayerId === null) continue;
    keptRows.push(p);
    heldPlayerIds.add(p.whitePlayerId);
    heldPlayerIds.add(p.blackPlayerId);
  }
  for (const p of pairings) {
    if (p.blackPlayerId !== null) continue;
    if (excludedPlayerIds.has(p.whitePlayerId) && !heldPlayerIds.has(p.whitePlayerId)) {
      keptRows.push(p);
      heldPlayerIds.add(p.whitePlayerId);
    } else {
      removedRowIds.push(p.id);
    }
  }
  // Restore board order among the kept rows.
  const order = new Map(pairings.map((p, i) => [p.id, i]));
  keptRows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);

  const toPairPlayerIds = activePlayerIds.filter(
    (id) => !heldPlayerIds.has(id) && !excludedPlayerIds.has(id),
  );
  if (toPairPlayerIds.length < 2) {
    return { ok: false, reason: "TOO_FEW_TO_PAIR", unpairedCount: toPairPlayerIds.length };
  }

  const requestedByePlayerIds = [...excludedPlayerIds].filter((id) => !heldPlayerIds.has(id));

  return { ok: true, keptRows, removedRowIds, heldPlayerIds, toPairPlayerIds, requestedByePlayerIds };
}

export type KeepPairedBoard =
  | { kind: "kept"; pairingId: string; boardNumber: number }
  | { kind: "game"; white: string; black: string; boardNumber: number }
  | { kind: "bye"; playerId: string; boardNumber: number }
  | { kind: "requestedBye"; playerId: string; boardNumber: number };

/**
 * Final board list for the round: every game (kept full boards AND engine
 * pairings together) in the standard display order used by normal Swiss
 * generation (`orderPairingsForDisplay`: leading score desc, best starting
 * rank, stable), then the engine's pairing-allocated bye, then kept
 * requested-bye rows, then new requested byes — the same tail order
 * `generateSwissRound` writes.
 */
export function assembleKeepPairedBoards(args: {
  keptRows: readonly KeepPairedRow[];
  enginePairings: readonly { white: string; black: string }[];
  engineByes: readonly { player: string }[];
  requestedByePlayerIds: readonly string[];
  scoreOf: (playerId: string) => number;
  rankOf: (playerId: string) => number;
}): KeepPairedBoard[] {
  type Game =
    | { kind: "kept"; pairingId: string; ids: string[] }
    | { kind: "game"; white: string; black: string; ids: string[] };
  const games: Game[] = [
    ...args.keptRows
      .filter((r) => r.blackPlayerId !== null)
      .map((r): Game => ({ kind: "kept", pairingId: r.id, ids: [r.whitePlayerId, r.blackPlayerId!] })),
    ...args.enginePairings.map((p): Game => ({ kind: "game", white: p.white, black: p.black, ids: [p.white, p.black] })),
  ];
  const ordered = orderPairingsForDisplay(games, {
    idsOf: (g) => g.ids,
    scoreOf: args.scoreOf,
    rankOf: args.rankOf,
  });

  const boards: KeepPairedBoard[] = [];
  let board = 1;
  for (const g of ordered) {
    boards.push(
      g.kind === "kept"
        ? { kind: "kept", pairingId: g.pairingId, boardNumber: board++ }
        : { kind: "game", white: g.white, black: g.black, boardNumber: board++ },
    );
  }
  for (const b of args.engineByes) {
    boards.push({ kind: "bye", playerId: b.player, boardNumber: board++ });
  }
  for (const r of args.keptRows) {
    if (r.blackPlayerId === null) boards.push({ kind: "kept", pairingId: r.id, boardNumber: board++ });
  }
  for (const id of args.requestedByePlayerIds) {
    boards.push({ kind: "requestedBye", playerId: id, boardNumber: board++ });
  }
  return boards;
}
