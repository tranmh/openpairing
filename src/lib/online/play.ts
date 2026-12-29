// Online play (docs/plans/online-play.md): the writers of a game — a move, a
// player's action, a clock running out, an arbiter's control. Each is one
// short transaction on the OnlineGame row alone (`lockGame`; no Round lock,
// no Tournament write, so boards never wait for each other): a pure
// `decide*` function on the stored columns, the patch with a bumped
// version, the BroadcastGame mirror. After commit: the broadcast revision,
// the hub, and the settle of a game that just finished.

import { db } from "@/lib/db";
import {
  decideControl,
  decideFlag,
  decideMove,
  decidePlayerAction,
  type ArbiterControl,
  type Decision,
  type GameColumns,
  type OnlineRefusal,
  type PlayerAction,
} from "./decide";
import { publishGame } from "./hub";
import { bumpBroadcastRevision, mirrorGame } from "./mirror";
import { settleGame } from "./settle";
import { GAME_INCLUDE, gameColumns, lockGame, toView, type GameRow } from "./store";
import type { OnlineGameView, Seat } from "./types";

export type PlayResult = { ok: true; view: OnlineGameView } | { ok: false; code: OnlineRefusal | "GAME_GONE" };

/** A game write is short: one row, one mirror row. */
export const GAME_WRITE_TX = { maxWait: 5_000, timeout: 10_000 } as const;

type TxOutcome = { ok: true; row: GameRow; finished: boolean } | { ok: false; code: OnlineRefusal | "GAME_GONE" };

async function runDecision(
  gameId: string,
  now: Date,
  decide: (columns: GameColumns) => Decision,
  options: { isMove?: boolean } = {},
): Promise<PlayResult> {
  const outcome = await db.$transaction(async (tx): Promise<TxOutcome> => {
    const row = await lockGame(tx, gameId);
    if (!row) return { ok: false, code: "GAME_GONE" };
    const decision = decide(gameColumns(row));
    if (!decision.ok) return decision;
    const updated = await tx.onlineGame.update({
      where: { id: gameId },
      data: { ...decision.patch, version: { increment: 1 } },
      include: GAME_INCLUDE,
    });
    await mirrorGame(tx, updated, options.isMove && decision.patch.ply !== undefined ? { lastMoveAt: now } : {});
    return { ok: true, row: updated, finished: decision.patch.status === "FINISHED" };
  }, GAME_WRITE_TX);
  if (!outcome.ok) return outcome;

  const { row } = outcome;
  await bumpBroadcastRevision(row.tournamentId).catch((err) =>
    console.error("[online] broadcast revision bump failed for tournament", row.tournamentId, err),
  );
  const view = toView(row, now);
  publishGame(view, row.tournamentId);
  if (outcome.finished) {
    // The sweeper retries a settle that fails here.
    await settleGame(row.id).catch((err) => console.error("[online] settle failed for game", row.id, err));
  }
  return { ok: true, view };
}

export function playMove(gameId: string, seat: Seat, uci: string, now: Date): Promise<PlayResult> {
  return runDecision(gameId, now, (columns) => decideMove(columns, seat, uci, now), { isMove: true });
}

export function playAction(gameId: string, seat: Seat, action: PlayerAction, now: Date): Promise<PlayResult> {
  return runDecision(gameId, now, (columns) => decidePlayerAction(columns, seat, action, now));
}

/** The sweeper's flag: the side to move ran out of time. */
export function flagGame(gameId: string, now: Date): Promise<PlayResult> {
  return runDecision(gameId, now, (columns) => decideFlag(columns, now));
}

/** An arbiter's control (`restart` is `startOnlineGames` with `only`, not this). */
export function controlGame(gameId: string, control: ArbiterControl, now: Date): Promise<PlayResult> {
  return runDecision(gameId, now, (columns) => decideControl(columns, control, now));
}
