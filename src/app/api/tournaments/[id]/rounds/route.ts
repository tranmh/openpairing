import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { loadRoundTranslators, type RoundGenerationContext } from "@/lib/pairing/round-generation/context";
import { generateRounds } from "@/lib/pairing/round-generation/dispatch";
import { auditStartingOrderOverride } from "@/lib/pairing/round-generation/notify";
import { isParticipantForeignKeyViolation } from "@/lib/pairing/round-generation/participant-fk";
import { prepareRoundGeneration, readOptionalJson } from "@/lib/pairing/round-generation/prelude";
import {
  commitPreviewedRound,
  parsePreviewCommit,
  previewRoundGeneration,
} from "@/lib/pairing/round-generation/preview";
import {
  PARTICIPANTS_CHANGED_DURING_GENERATION_CODE,
  PARTICIPANTS_CHANGED_DURING_GENERATION_KEY,
} from "@/lib/stages/stage-status";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

/**
 * POST /api/tournaments/[id]/rounds — generate the next round(s).
 *
 * parse/validate → guard → plan by stage pairing system → persist → respond.
 * Every guard and every per-type generator (`plan()` + `persist()`) lives in
 * `src/lib/pairing/round-generation/`; this handler only wires them together.
 * The 500 fallback is route()'s. A pairing insert that failed the foreign
 * key of a player (or team) deleted while the round was generated answers
 * the participant refusal of `markStageActive` (409; see participant-fk.ts),
 * for a plain generation and a preview commit alike.
 *
 * - `?preview=1`: the pairing preview — the plan, its hash and every block,
 *   nothing written (preview.ts).
 * - body `{ previewHash, previewToken }`: commit exactly the previewed plan,
 *   or 409 PREVIEW_STALE when anything that decides it changed.
 * - neither: generation as it has always been (plan, then persist).
 */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/rounds",
  {
    ns: "common",
    onError: async (err) => {
      if (!isParticipantForeignKeyViolation(err)) return undefined;
      const tApi = await getTranslations("tournamentApi");
      return NextResponse.json(
        {
          error: tApi(PARTICIPANTS_CHANGED_DURING_GENERATION_KEY),
          code: PARTICIPANTS_CHANGED_DURING_GENERATION_CODE,
        },
        { status: 409 },
      );
    },
  },
  async (request, { id }) => {
    const t = await loadRoundTranslators();
    const { session } = authed(await requireTournamentAccess(id));
    const body = await readOptionalJson(request);

    if (new URL(request.url).searchParams.get("preview") === "1") {
      return previewRoundGeneration({ request, id, session, t, body });
    }

    let response: NextResponse;
    let ctx: RoundGenerationContext | undefined;
    const commit = parsePreviewCommit(body);
    if (commit) {
      ({ response, ctx } = await commitPreviewedRound({ request, id, session, t, body, commit }));
    } else {
      const prepared = await prepareRoundGeneration({ request, id, session, t, body });
      if ("response" in prepared) return prepared.response;
      ctx = prepared.ctx;
      response = await generateRounds(ctx);
    }

    // "Continue anyway" over an unsorted round-1 starting order: generators
    // attach the deviation to their round-1 ROUND_GENERATED entry. The two
    // that do not (a placement bracket or playoff round robin stage creating
    // round 1 after every round of the qualifying stage was deleted) get a
    // fallback row here, once the round actually exists.
    const override = ctx?.startingOrderOverride;
    if (override && !override.recorded && response.status < 300) {
      await auditStartingOrderOverride(id, session, override);
    }
    return response;
  },
);
