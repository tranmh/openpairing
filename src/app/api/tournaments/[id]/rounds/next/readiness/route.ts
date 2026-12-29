import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, blockTranslator, route } from "@/lib/api/route";
import { blockBody } from "@/lib/blocks/response";
import {
  checkNextRoundGenerator,
  loadGenerationReadiness,
} from "@/lib/pairing/round-generation/readiness";
import { isSystem } from "@/lib/tournament-types";

type Params = { id: string };

/**
 * GET /api/tournaments/[id]/rounds/next/readiness — can the next round be
 * generated, and if not, why (docs/plans/arbiter-flexibility.md, Phase 1).
 *
 * `{ ready, nextRoundNumber, pairingSystem, pairingSystemLabel,
 *    blocks: [{ error, code, block }], manual: { ready, blocks }, notices }` — every block the POST
 * /api/tournaments/[id]/rounds prelude would answer, in its order, each in
 * the explained-block shape the POST answers with 409. `pairingSystem` is
 * the ACTIVE stage's system, i.e. what the next round will be paired as.
 * `notices` (same shape, plus `teams`) never block: teams short of boards
 * (paired, each empty board lost by forfeit) or without an active player.
 * `blocks` also holds what the per-type generator would refuse (unrated
 * players in round 1, missing groups, a tied knockout match, …), checked
 * without running the pairing engine.
 *
 * A read: foreign arbiters may view it (requireTournamentReadAccess), and it
 * writes nothing — not even the implicit stage the POST would materialize.
 */
export const GET = route<Params>(
  "GET /api/tournaments/[id]/rounds/next/readiness",
  { ns: "common" },
  async (request, { id }) => {
    const { session } = authed(await requireTournamentReadAccess(id));

    const tournament = await db.tournament.findUnique({ where: { id } });
    if (!tournament) {
      const tE = await getTranslations("apiError");
      return NextResponse.json({ error: tE("tournamentNotFound") }, { status: 404 });
    }

    const readiness = await loadGenerationReadiness(tournament, {
      checkGenerator: (blocks) => checkNextRoundGenerator({ request, id, session, blocks }),
    });
    const translate = await blockTranslator();
    let pairingSystemLabel: string | null = null;
    if (readiness.pairingSystem) {
      if (isSystem(readiness.pairingSystem, "PLACEMENT_BRACKET")) {
        const tStages = await getTranslations("stages");
        pairingSystemLabel = tStages("system.PLACEMENT_BRACKET");
      } else {
        const tType = await getTranslations("tournamentType");
        pairingSystemLabel = tType(readiness.pairingSystem);
      }
    }

    return NextResponse.json({
      ready: readiness.ready,
      nextRoundNumber: readiness.nextRoundNumber,
      pairingSystem: readiness.pairingSystem,
      pairingSystemLabel,
      blocks: readiness.blocks.map((b) => blockBody(b, translate, id)),
      // What a round made by hand would meet (Phase 2): the panel's "create
      // round by hand" is offered when every one of these can be accepted.
      manual: {
        ready: readiness.manual.ready,
        blocks: readiness.manual.blocks.map((b) => blockBody(b, translate, id)),
      },
      // Not blocking (final review, finding 12): teams short of boards / without players.
      notices: readiness.notices.map((b) => blockBody(b, translate, id)),
    });
  },
);
