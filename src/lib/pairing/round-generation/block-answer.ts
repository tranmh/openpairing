import { NextResponse } from "next/server";
import type { Tournament } from "@/generated/prisma/client";
import {
  generatorRefusalBlock,
  unratedPreflightBlock,
  type GeneratorRefusalKey,
} from "@/lib/blocks/generation";
import { BLOCK_STATUS, blockBody, type BlockInstance } from "@/lib/blocks/response";
import { formatPreflightError, type PreflightError } from "@/lib/pairing/preflight-validation";
import { isSwissSystem } from "@/lib/tournament-types";
import type { RoundGenerationContext, RoundTranslators } from "./context";
import { translatorFor } from "./context";

/**
 * The 409 answer of an explained block (docs/plans/arbiter-flexibility.md),
 * translated with the rounds route's translators: `{ error, code, block }`,
 * `error` / `code` as the refusal answered before. Shared by the prelude and
 * the per-type generators.
 */
export function blockAnswer(
  instance: BlockInstance,
  tournamentId: string,
  t: RoundTranslators,
): NextResponse {
  const response = NextResponse.json(blockBody(instance, translatorFor(t), tournamentId), {
    status: BLOCK_STATUS,
  });
  ANSWERED_BLOCKS.set(response, instance);
  return response;
}

/**
 * The block each answer of `blockAnswer` was built from: the readiness GET
 * reports a generator's refusal as the block itself (`checkRoundGeneration`,
 * dispatch.ts) instead of parsing the answer back.
 */
const ANSWERED_BLOCKS = new WeakMap<object, BlockInstance>();

/** The block a response of `blockAnswer` explains; undefined for any other response. */
export function answeredBlock(response: object): BlockInstance | undefined {
  return ANSWERED_BLOCKS.get(response);
}

/**
 * A generator-level refusal (too few participants, missing groups, a missing
 * host) as its explained block; `error` stays `tournamentApi.<key>`.
 */
export function refusalAnswer(
  ctx: { id: string; t: RoundTranslators },
  key: GeneratorRefusalKey,
  params?: Record<string, string | number>,
): NextResponse {
  return blockAnswer(generatorRefusalBlock(key, params), ctx.id, ctx.t);
}

/**
 * KO_MATCH_TIED (class ii): a level match cannot be advanced past. The
 * `roundNumber` / `tiedMatches` wire shape the tied-match resolver reads
 * (src/components/pairing/knockout-view.tsx) stays at the top level; the
 * workaround opens that resolver for `roundNumber`.
 *
 * `doubleForfeit`: at least one of the answered matches was not played (all
 * its games double forfeits, D4 Q4); the error then says that no game was
 * played and no tiebreak game is paired.
 */
export function koTiedAnswer(
  ctx: { id: string; t: RoundTranslators },
  tie: { roundNumber: number; tiedMatches: unknown[] },
  options: { doubleForfeit?: boolean } = {},
): NextResponse {
  return blockAnswer(
    {
      code: "KO_MATCH_TIED",
      error: {
        ns: "tournamentApi",
        key: options.doubleForfeit ? "koMatchDoubleForfeit" : "koMatchTiedNeedsResolution",
      },
      extra: tie,
      workaroundParams: { resolveTiedMatch: { roundNumber: tie.roundNumber } },
    },
    ctx.id,
    ctx.t,
  );
}

/**
 * The round-1 rating preflight of a Swiss system (individual or team) as its
 * explained block (altbach-day FINDING-03): NO_RATING_FOR_DISPLAY under
 * "rating required", BLANKET_DEFAULT_NOT_CONFIGURED for "uniform default
 * rating" without a value. `code`, `count`, `affectedNames` and `details`
 * stay at the top level (the clients' lottery dialog reads them).
 *
 * The lottery is offered where `?unratedLottery=1` applies — the prelude's
 * rule: a Swiss system, round 1, "rating required" — and not under FIDE mode
 * (C.04.2 §2.1 wants an estimated rating per player: FIDE_UNRATED_LOTTERY).
 *
 * A regenerate of a paired round 1 (`options.regenerate`, follow-up F-A4)
 * answers the same block without the lottery: the lottery creates round 1,
 * which already exists. The settings and rating links stay its ways out.
 */
export function unratedPreflightAnswer(
  ctx: {
    id: string;
    t: RoundTranslators;
    tournament: Pick<Tournament, "unratedHandling" | "fideMode" | "fideRatingType">;
    stageSystem: RoundGenerationContext["stageSystem"];
    nextRoundNumber: number;
  },
  error: PreflightError,
  options: { regenerate?: boolean } = {},
): NextResponse {
  const { tournament } = ctx;
  const formatted = formatPreflightError(error, ctx.t.tp, ctx.t.tsd, tournament.fideRatingType);
  const lotteryOffered =
    !options.regenerate &&
    isSwissSystem(ctx.stageSystem) &&
    ctx.nextRoundNumber === 1 &&
    tournament.unratedHandling === "ESTIMATE_REQUIRED" &&
    tournament.fideMode !== "ACTIVE";
  return blockAnswer(
    unratedPreflightBlock({
      code: formatted.code,
      count: formatted.count,
      affectedNames: formatted.affectedNames,
      message: formatted.error,
      details: formatted.details,
      lotteryOffered,
    }),
    ctx.id,
    ctx.t,
  );
}
