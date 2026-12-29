/**
 * The pairing preview and its commit (docs/plans/arbiter-flexibility.md,
 * Phase 5).
 *
 * - `POST /rounds?preview=1` runs the prelude without a write (read-only
 *   stage lookup, no backup, acknowledged blocks only simulated) and the
 *   generator's `plan()`, and answers the plan for display, the points before
 *   the round, every block (acknowledged or not) and — when there is a plan —
 *   its `previewHash` and `previewToken`.
 * - `POST /rounds` with `{ previewHash, previewToken }` persists exactly that
 *   plan when nothing that decides it has changed, or answers 409
 *   PREVIEW_STALE and writes nothing. Why the plan travels in a signed token
 *   (and is not recomputed or stashed on the server): preview-hash.ts.
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import type { PlanOutcome } from "./plan";
import { acknowledgedBlocks, isAcknowledged, parseAcknowledgements } from "@/lib/blocks/acks";
import { blockBody, type BlockBody, type BlockInstance } from "@/lib/blocks/response";
import { isSystem } from "@/lib/tournament-types";
import { blockAnswer } from "./block-answer";
import { translatorFor, type RoundGenerationContext, type RoundGenerationSession, type RoundTranslators } from "./context";
import { persistRoundGeneration, planRoundGeneration } from "./dispatch";
import type { GenerationPlan, PlanGenerator, PlanResult } from "./plan";
import { prepareRoundGeneration } from "./prelude";
import { isRoundAlreadyCreated } from "./round-already-created";
import { buildPreviewDisplay, type PreviewRound } from "./preview-display";
import { teamByeEngineScore, teamScoringRule, type TeamScoringRule } from "@/lib/team/bye-points";
import {
  computePreviewHash,
  decodePreviewToken,
  encodePreviewToken,
  type PreviewOptions,
} from "./preview-hash";
import { loadGenerationInputsDigest } from "./preview-inputs";

/** A block as the preview reports it: the block answer, and whether the request accepts it. */
export type PreviewBlock = BlockBody & { acknowledged: boolean };

/** The answer of `POST /rounds?preview=1`. */
export interface RoundPreview {
  preview: true;
  /** A plan exists: "create this round" commits it. */
  ready: boolean;
  previewHash: string | null;
  previewToken: string | null;
  /** The (first) round the plan creates; null when the prelude refused before knowing it. */
  roundNumber: number | null;
  pairingSystem: string | null;
  /** "This round will be paired as: …" — the system's name in the request locale. */
  pairingSystemLabel: string | null;
  manual: boolean;
  outcome: PlanOutcome | null;
  /** Every block met — the prelude's (acknowledged or not) and the generator's. */
  blocks: PreviewBlock[];
  /** A refusal that is not an explained block (a 400 of the generator, a lottery misuse). */
  refusal: { status: number; error: string | null; code: string | null } | null;
  rounds: PreviewRound[];
  scoresBefore: Record<string, number>;
  teamScoresBefore: Record<string, number>;
}

/** The system's name as the readiness panel says it ("This round will be paired as: …"). */
async function pairingSystemLabel(system: RoundGenerationContext["stageSystem"]): Promise<string> {
  if (isSystem(system, "PLACEMENT_BRACKET")) return (await getTranslations("stages"))("system.PLACEMENT_BRACKET");
  const tType = (await getTranslations("tournamentType")) as unknown as (key: string) => string;
  return tType(system);
}

/** The request's options that decide the plan (they are part of the hash). */
export function generationOptions(searchParams: URLSearchParams, acks: ReadonlySet<string>): PreviewOptions {
  const manual = searchParams.get("manual") === "1";
  return {
    manual,
    bracket: manual ? searchParams.get("bracket") : null,
    engine: searchParams.get("engine"),
    acknowledge: [...acks].sort(),
  };
}

/** `?preview=1`; false for a request without a parseable URL (callers that never had one). */
export function isPreviewRequest(request: Request): boolean {
  try {
    return new URL(request.url).searchParams.get("preview") === "1";
  } catch {
    return false;
  }
}

/** `{ previewHash, previewToken }` of a commit body; null when the body asks for none. */
export function parsePreviewCommit(body: unknown): { previewHash: string; previewToken: string } | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { previewHash, previewToken } = body as { previewHash?: unknown; previewToken?: unknown };
  if (typeof previewHash !== "string" || previewHash === "") return null;
  return { previewHash, previewToken: typeof previewToken === "string" ? previewToken : "" };
}

/** The body of a refusal (a `NextResponse`, or the route tests' `{ body, status }` stand-in). */
async function responseBody(response: NextResponse): Promise<Record<string, unknown> | null> {
  const r = response as unknown as { clone?: () => Response; body?: unknown };
  try {
    const body = typeof r.clone === "function" ? await r.clone().json() : r.body;
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function isBlockBody(body: Record<string, unknown> | null): body is BlockBody {
  return !!body && typeof body.block === "object" && body.block !== null;
}

function emptyPreview(): RoundPreview {
  return {
    preview: true,
    ready: false,
    previewHash: null,
    previewToken: null,
    roundNumber: null,
    pairingSystem: null,
    pairingSystemLabel: null,
    manual: false,
    outcome: null,
    blocks: [],
    refusal: null,
    rounds: [],
    scoresBefore: {},
    teamScoresBefore: {},
  };
}

/** A refusal's answer as the preview reports it: a block, or the plain refusal. */
async function reportRefusal(preview: RoundPreview, response: NextResponse) {
  const body = await responseBody(response);
  if (isBlockBody(body)) {
    if (!preview.blocks.some((b) => b.block.code === body.block.code)) {
      preview.blocks.push({ ...body, acknowledged: false });
    }
    return;
  }
  preview.refusal = {
    status: response.status,
    error: typeof body?.error === "string" ? body.error : null,
    code: typeof body?.code === "string" ? body.code : null,
  };
}

/**
 * `POST /rounds?preview=1`: what the next round would be, without writing.
 * Always 200 (after the access guard): `ready` tells whether a plan exists.
 */
export async function previewRoundGeneration(args: {
  request: Request;
  id: string;
  session: RoundGenerationSession;
  t: RoundTranslators;
  body: unknown;
}): Promise<NextResponse> {
  const { request, id, t, body } = args;
  const searchParams = new URL(request.url).searchParams;
  // The digest first: a change landing while the plan is made then makes the
  // preview stale at commit time instead of slipping into the hash.
  const inputsDigest = await loadGenerationInputsDigest(id);

  const prepared = await prepareRoundGeneration({ ...args, mode: "preview", body });
  const preview = emptyPreview();
  const translate = translatorFor(t);
  const acks = prepared.acks ?? parseAcknowledgements({ searchParams, body });
  const reportBlocks = (blockers: readonly BlockInstance[]) => {
    for (const instance of blockers) {
      preview.blocks.push({ ...blockBody(instance, translate, id), acknowledged: isAcknowledged(instance, acks) });
    }
  };

  if ("response" in prepared) {
    if (prepared.blockers && prepared.blockers.length > 0) {
      reportBlocks(prepared.blockers);
      // A refusal outside the blocks (FIDE mode, the lottery) still says why.
      const body = await responseBody(prepared.response);
      if (!isBlockBody(body)) await reportRefusal(preview, prepared.response);
    } else {
      await reportRefusal(preview, prepared.response);
    }
    return NextResponse.json(preview, { status: 200 });
  }

  const { ctx } = prepared;
  reportBlocks(acknowledgedBlocks(prepared.blockers, acks));
  preview.roundNumber = ctx.nextRoundNumber;
  preview.pairingSystem = ctx.stageSystem;
  preview.pairingSystemLabel = await pairingSystemLabel(ctx.stageSystem);
  preview.manual = ctx.manual;

  return answerWithPlan(preview, {
    id,
    planned: await planRoundGeneration(ctx),
    options: generationOptions(searchParams, acks),
    inputsDigest,
    // A team bye seats a team on what the engine counts it (match list order).
    teamByeScore: teamByeEngineScore(ctx.tournament),
    teamRule: teamScoringRule(ctx.tournament),
  });
}

/** The preview with the plan's hash, token and display — or the plan step's refusal. */
async function answerWithPlan(
  preview: RoundPreview,
  args: {
    id: string;
    planned: PlanResult;
    options: PreviewOptions;
    inputsDigest: string;
    teamByeScore?: number;
    teamRule?: TeamScoringRule;
  },
): Promise<NextResponse> {
  const { id, planned, options, inputsDigest } = args;
  if (!planned.ok) {
    await reportRefusal(preview, planned.response);
    return NextResponse.json(preview, { status: 200 });
  }
  const plan = planned.plan;
  const previewHash = computePreviewHash({ tournamentId: id, options, inputsDigest, plan });
  const display = await buildPreviewDisplay(id, plan, args.teamByeScore, args.teamRule);
  return NextResponse.json(
    {
      ...preview,
      ready: true,
      previewHash,
      previewToken: encodePreviewToken(plan, previewHash),
      outcome: plan.outcome,
      ...display,
    } satisfies RoundPreview,
    { status: 200 },
  );
}

/**
 * The preview of regenerating a PAIRED Swiss round (`POST
 * /rounds/[n]/regenerate?preview=1`): the round as it would look afterwards.
 * `planned` is null when an unaccepted block stops it before planning.
 */
export async function previewRegeneration(args: {
  id: string;
  t: RoundTranslators;
  roundNumber: number;
  planned: PlanResult | null;
  blockers: readonly BlockInstance[];
  acks: ReadonlySet<string>;
  options: PreviewOptions;
  inputsDigest: string;
}): Promise<NextResponse> {
  const { id, t, acks } = args;
  const translate = translatorFor(t);
  const preview: RoundPreview = {
    ...emptyPreview(),
    roundNumber: args.roundNumber,
    pairingSystem: "SWISS",
    pairingSystemLabel: await pairingSystemLabel("SWISS"),
    blocks: args.blockers.map((instance) => ({
      ...blockBody(instance, translate, id),
      acknowledged: isAcknowledged(instance, acks),
    })),
  };
  if (!args.planned) return NextResponse.json(preview, { status: 200 });
  return answerWithPlan(preview, { id, planned: args.planned, options: args.options, inputsDigest: args.inputsDigest });
}

/**
 * The plan of a commit when it is still the previewed one: the token's
 * signature holds and the hash recomputed from it, the request's options and
 * the inputs as they are now equals `previewHash`. Null otherwise (stale,
 * forged, another preview's token).
 */
export function verifiedPreviewPlan(args: {
  id: string;
  commit: { previewHash: string; previewToken: string };
  options: PreviewOptions;
  inputsDigest: string;
}): GenerationPlan | null {
  const plan = decodePreviewToken(args.commit.previewToken, args.commit.previewHash);
  if (!plan) return null;
  const hash = computePreviewHash({
    tournamentId: args.id,
    options: args.options,
    inputsDigest: args.inputsDigest,
    plan,
  });
  return hash === args.commit.previewHash ? plan : null;
}

/** 409 PREVIEW_STALE: nothing was written; the arbiter previews again. */
export function previewStaleAnswer(id: string, t: RoundTranslators): NextResponse {
  return blockAnswer(
    {
      code: "PREVIEW_STALE",
      error: { ns: "tournamentApi", key: "previewStale" },
    },
    id,
    t,
  );
}

/** The generators that may have made a plan for this context (dispatch.ts's choice). */
function plannedBy(ctx: RoundGenerationContext): readonly PlanGenerator[] {
  if (ctx.manual) return ["manual"];
  if (ctx.isPlayoffRoundRobin) return ["playoff-round-robin"];
  if (isSystem(ctx.stageSystem, "ROUND_ROBIN")) return ["round-robin"];
  if (isSystem(ctx.stageSystem, "SWISS_TEAM")) return ["swiss-team"];
  if (isSystem(ctx.stageSystem, "RR_TEAM")) return ["rr-team"];
  if (isSystem(ctx.stageSystem, "WAM")) return ["wam"];
  if (ctx.isKnockout) return ["knockout-individual", "knockout-double-elim", "knockout-team", "complete-bracket"];
  if (ctx.isPlacement) return ["placement", "complete-bracket"];
  return ["swiss"];
}

/**
 * `POST /rounds` with `{ previewHash, previewToken }`: persist exactly the
 * previewed plan.
 *
 * Before any write: the token's signature, and the hash recomputed from the
 * plan in it, the request's options and the inputs as they are now — any
 * difference is PREVIEW_STALE. Then the prelude as for every generation
 * (auto-backup, accepted blocks), and the generator's `persist()` with the
 * plan; the engine does not run again. Inside the transaction every re-check
 * of `persist()` stays (placeholder lock, the Tournament-row lock with the
 * type / stage check, withdrawn players of a Swiss round); a second commit
 * of the same preview that got past the hash check meanwhile meets the
 * unique round number and answers PREVIEW_STALE too.
 */
export async function commitPreviewedRound(args: {
  request: Request;
  id: string;
  session: RoundGenerationSession;
  t: RoundTranslators;
  body: unknown;
  commit: { previewHash: string; previewToken: string };
}): Promise<{ response: NextResponse; ctx?: RoundGenerationContext }> {
  const { request, id, t, body, commit } = args;
  const searchParams = new URL(request.url).searchParams;
  const stale = () => ({ response: previewStaleAnswer(id, t) });

  const inputsDigest = await loadGenerationInputsDigest(id);
  const options = generationOptions(searchParams, parseAcknowledgements({ searchParams, body }));
  const plan = verifiedPreviewPlan({ id, commit, options, inputsDigest });
  if (!plan) return stale();

  const prepared = await prepareRoundGeneration({ ...args, mode: "generate", body });
  if ("response" in prepared) return { response: prepared.response };
  const { ctx } = prepared;
  if (plan.nextRoundNumber !== ctx.nextRoundNumber || !plannedBy(ctx).includes(plan.generator)) {
    return { response: previewStaleAnswer(id, t), ctx };
  }

  try {
    return { response: await persistRoundGeneration(ctx, plan), ctx };
  } catch (err) {
    // A concurrent commit or generation created the round first.
    if (isRoundAlreadyCreated(err)) return { response: previewStaleAnswer(id, t), ctx };
    throw err;
  }
}
