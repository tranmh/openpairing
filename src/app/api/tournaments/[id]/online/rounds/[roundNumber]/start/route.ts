import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { authed, exit, parseRoundNumber, route, validate } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { startOnlineGames } from "@/lib/online/start-round";
import { boardNumberOf, loadGameOfBoard } from "@/lib/online/store";
import { onlineStartSchema } from "@/lib/validations/online";
import { onlineRefusal } from "../../../_actions/shared";

type Params = { id: string; roundNumber: string };

/** The body is optional: none (or `{}`) starts the whole round. A malformed one is a 400. */
async function readOptionalJson(request: Request): Promise<unknown> {
  const raw = await request.text();
  if (raw.trim() === "") return {};
  try {
    return JSON.parse(raw);
  } catch {
    const t = await getTranslations("apiError");
    exit(NextResponse.json({ error: t("invalidJson") }, { status: 400 }));
  }
}

/**
 * Starts the round's online games: every paired board without a result and
 * without a running game gets an ACTIVE game, White's clock running. With
 * `pairingId` / `boardPairingId`, only that board (a restart).
 */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/online/rounds/[roundNumber]/start",
  { ns: "apiError" },
  async (request, { id, roundNumber: rawRoundNumber }) => {
    const { session } = authed(await requireTournamentAccess(id));
    const roundNumber = parseRoundNumber(rawRoundNumber);
    const round = await db.round.findFirst({ where: { tournamentId: id, roundNumber }, select: { id: true } });
    if (!round) {
      const t = await getTranslations("apiError");
      return NextResponse.json({ error: t("roundNotFound") }, { status: 404 });
    }
    const only = validate(onlineStartSchema, await readOptionalJson(request), {
      ns: "apiError",
      key: "validationFailed",
    });
    const single = only.pairingId || only.boardPairingId ? only : undefined;

    const result = await startOnlineGames({ tournamentId: id, roundId: round.id, only: single, now: new Date() });
    if (!result.ok) {
      if (result.code === "ROUND_GONE") {
        const t = await getTranslations("apiError");
        return NextResponse.json({ error: t("roundNotFound") }, { status: 404 });
      }
      return onlineRefusal(result.code);
    }

    const game = single && result.started > 0 ? await loadGameOfBoard(single) : null;
    await logAudit({
      tournamentId: id,
      actor: userActor(session),
      type: "ONLINE_ROUND_STARTED",
      entity: { type: "Round", id: round.id },
      meta: {
        roundNumber,
        started: result.started,
        ...(single ? { ...single, ...(game ? { board: boardNumberOf(game), gameId: game.id } : {}) } : {}),
      },
    });
    return NextResponse.json({ started: result.started });
  },
);
