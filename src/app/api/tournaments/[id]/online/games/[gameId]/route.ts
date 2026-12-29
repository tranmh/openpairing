import { NextResponse } from "next/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { authed, parseBody, route } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { controlGame } from "@/lib/online/play";
import { startOnlineGames } from "@/lib/online/start-round";
import { boardNumberOf, loadGameOfBoard, toView, type GameRow } from "@/lib/online/store";
import type { OnlineGameView } from "@/lib/online/types";
import { arbiterControlSchema, type ArbiterControlInput } from "@/lib/validations/online";
import { onlineRefusal, tournamentGame } from "../../_actions/shared";

type Params = { id: string; gameId: string };

type ControlOutcome = { ok: true; view: OnlineGameView } | { ok: false; code: string };

/**
 * `restart`: the start with `only` — a new game replaces an aborted one (or a
 * finished, settled one whose result was cleared since). A board the start
 * would not restart (a game still running, a result entered) is NOTHING_TO_DO.
 */
async function restart(tournamentId: string, row: GameRow, now: Date): Promise<ControlOutcome> {
  const only = row.pairingId ? { pairingId: row.pairingId } : { boardPairingId: row.boardPairingId ?? undefined };
  const started = await startOnlineGames({ tournamentId, roundId: row.roundId, only, now });
  if (!started.ok) return { ok: false, code: started.code === "ROUND_GONE" ? "GAME_GONE" : started.code };
  if (started.started === 0) return { ok: false, code: "NOTHING_TO_DO" };
  const fresh = await loadGameOfBoard(row);
  return fresh ? { ok: true, view: toView(fresh, now) } : { ok: false, code: "GAME_GONE" };
}

/** What the audit entry records of the control beyond its action. */
function controlMeta(control: ArbiterControlInput): Record<string, unknown> {
  if (control.action === "adjudicate") return { result: control.result };
  if (control.action === "set-clocks") return { whiteMs: control.whiteMs, blackMs: control.blackMs };
  return {};
}

/** An arbiter's control of one game: pause, resume, set clocks, adjudicate, abort, restart. */
export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/online/games/[gameId]",
  { ns: "apiError" },
  async (request, { id, gameId }) => {
    const { session } = authed(await requireTournamentAccess(id));
    const row = await tournamentGame(id, gameId);
    const control = await parseBody(request, arbiterControlSchema, { ns: "apiError", key: "validationFailed" });
    const now = new Date();

    const result: ControlOutcome =
      control.action === "restart" ? await restart(id, row, now) : await controlGame(gameId, control, now);
    if (!result.ok) return onlineRefusal(result.code);

    await logAudit({
      tournamentId: id,
      actor: userActor(session),
      type: "ONLINE_GAME_CONTROLLED",
      entity: { type: "OnlineGame", id: gameId },
      meta: {
        gameId,
        roundNumber: row.round.roundNumber,
        board: boardNumberOf(row),
        action: control.action,
        ...controlMeta(control),
        ...(control.action === "restart" ? { newGameId: result.view.id } : {}),
      },
    });
    return NextResponse.json({ game: result.view });
  },
);
