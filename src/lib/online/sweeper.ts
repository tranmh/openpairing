// Online play (docs/plans/online-play.md): the in-process sweeper. Started
// from src/instrumentation.ts, same pattern as the broadcast poller (module
// timer, re-entrancy guard, `unref`). Single replica only.
//
// Every second: games whose clock ran out are flagged, finished games whose
// result did not reach the result entry are settled again, and running games
// whose result was decided elsewhere (entered by hand, force-completed round,
// random fill) are aborted and marked settled. Deadlines live in the
// database, so a restart loses nothing.

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { controlGame, flagGame } from "./play";
import { settleGame } from "./settle";

const TICK_MS = 1_000;
/** A finished game is retried only after its own settle had time to run. */
export const SETTLE_RETRY_AFTER_MS = 5_000;
/** Per tick; the rest follow on the next tick. */
const BATCH = 200;

/**
 * A running game whose result was decided elsewhere: its pairing / board
 * pairing carries a result, or its round is COMPLETED. The entered result
 * wins; the game must not keep running.
 */
export const DECIDED_ELSEWHERE_WHERE = {
  status: { in: ["ACTIVE", "PAUSED"] },
  OR: [
    { pairing: { is: { result: { not: "NOT_PLAYED" } } } },
    { boardPairing: { is: { result: { not: "NOT_PLAYED" } } } },
    { round: { is: { status: "COMPLETED" } } },
  ],
} satisfies Prisma.OnlineGameWhereInput;

let timer: NodeJS.Timeout | null = null;
let ticking = false;

export function startOnlineSweeper(): void {
  if (timer) return;
  timer = setInterval(() => {
    void tick().catch((err) => console.error("[online] sweeper tick failed:", err));
  }, TICK_MS);
  timer.unref?.();
  console.log("[online] game sweeper started (1s tick)");
}

/** Test/shutdown hook. */
export function stopOnlineSweeper(): void {
  if (timer) clearInterval(timer);
  timer = null;
  ticking = false;
}

/** One sweep. Exported for tests. Errors are logged per game and never stop the tick. */
export async function tick(now: Date = new Date()): Promise<void> {
  if (ticking) return; // a slow previous tick is still running
  ticking = true;
  try {
    const due = await db.onlineGame.findMany({
      where: { status: "ACTIVE", deadlineAt: { lte: now } },
      select: { id: true },
      orderBy: { deadlineAt: "asc" },
      take: BATCH,
    });
    for (const { id } of due) {
      try {
        await flagGame(id, now);
      } catch (err) {
        console.error("[online] flag failed for game", id, err);
      }
    }

    const unsettled = await db.onlineGame.findMany({
      where: {
        status: "FINISHED",
        settledAt: null,
        finishedAt: { lt: new Date(now.getTime() - SETTLE_RETRY_AFTER_MS) },
      },
      select: { id: true },
      orderBy: { finishedAt: "asc" },
      take: BATCH,
    });
    for (const { id } of unsettled) {
      try {
        await settleGame(id);
      } catch (err) {
        console.error("[online] settle failed for game", id, err);
      }
    }

    // Aborted like an arbiter's abort (mirror, revision, hub), then settled:
    // nothing retries it and the arbiter grid shows no "not settled" warning.
    const decided = await db.onlineGame.findMany({
      where: DECIDED_ELSEWHERE_WHERE,
      select: { id: true },
      orderBy: { startedAt: "asc" },
      take: BATCH,
    });
    for (const { id } of decided) {
      try {
        const aborted = await controlGame(id, { action: "abort" }, now);
        if (!aborted.ok) {
          if (aborted.code !== "GAME_GONE" && aborted.code !== "GAME_OVER") {
            console.error("[online] abort refused for game decided elsewhere", id, aborted.code);
          }
          continue;
        }
        await db.onlineGame.updateMany({ where: { id, settledAt: null }, data: { settledAt: now } });
      } catch (err) {
        console.error("[online] abort failed for game decided elsewhere", id, err);
      }
    }
  } finally {
    ticking = false;
  }
}
