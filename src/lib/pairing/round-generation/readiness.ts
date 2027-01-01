import type { StagePairingSystem, Tournament } from "@/generated/prisma/client";
import { effectiveDefinition } from "@/lib/blocks/definitions";
import { explainGenerationBlockers } from "@/lib/blocks/generation";
import type { BlockInstance } from "@/lib/blocks/response";
import { previewActiveStage } from "@/lib/stages/ensure-stage";
import { isKnockoutSystem, isSystem } from "@/lib/tournament-types";
import { loadParticipationNotices } from "@/lib/league/participation-notices";
import { loadRoundTranslators, type RoundGenerationSession } from "./context";
import { checkRoundGeneration } from "./dispatch";
import { loadGenerationState } from "./generation-state";
import { loadKoContinuationBlock } from "./ko-continuation";
import { prepareRoundGeneration } from "./prelude";
import { loadShortTeamNotices } from "./short-teams";

export interface GenerationReadiness {
  /** Nothing the prelude can see blocks the next round. */
  ready: boolean;
  /** The round the next generation creates; null after a stage error. */
  nextRoundNumber: number | null;
  /** The ACTIVE stage's pairing system — what the next round is paired as (not `tournament.type`). */
  pairingSystem: StagePairingSystem | null;
  /** Every block, in the prelude's guard order. */
  blocks: BlockInstance[];
  /**
   * What a round made by hand (`POST /rounds?manual=1`) would meet
   * (docs/plans/arbiter-flexibility.md, Phase 2): `ready` when every block it
   * meets can be accepted (an unfinished round, a finished schedule, …).
   */
  manual: { ready: boolean; blocks: BlockInstance[] };
  /**
   * What does not stop the round but the arbiter should know first (final
   * review, finding 12): teams short of boards (paired, each empty board lost
   * by forfeit) and teams without an active player (not paired).
   */
  notices: BlockInstance[];
}

/**
 * Whether the next round can be generated, and why not: the same reads
 * (`loadGenerationState`) and the same guards (`explainGenerationBlockers`)
 * as POST /api/tournaments/[id]/rounds, with the read-only stage resolution
 * (`previewActiveStage`). A broken pipeline invariant (5xx stage error)
 * throws, as it alerts in the POST.
 *
 * A knockout bracket with rounds made by hand also gets KO_MANUAL_LAYOUT when
 * automatic advancement could not continue from it (the KO generators answer
 * the same block).
 *
 * `checkGenerator` adds what only the per-type generator sees (too few
 * participants, missing or one-player groups, a tied KO match, unrated
 * players in round 1, …): asked when every guard block can be accepted, with
 * all of them accepted — what the round would meet after the arbiter accepts
 * them (`checkNextRoundGenerator`). Only an engine that finds no pairing is
 * left to the preview and the POST.
 */
export async function loadGenerationReadiness(
  tournament: Tournament,
  opts: { checkGenerator?: (blocks: readonly BlockInstance[]) => Promise<BlockInstance | null> } = {},
): Promise<GenerationReadiness> {
  const facts = await loadGenerationState(tournament, {
    resolveStage: (t) => previewActiveStage(t),
    runSortCheck: true,
    manual: false,
  });
  if ("fatal" in facts) throw facts.fatal;
  const blocks = explainGenerationBlockers(facts.state);
  const manualBlocks = explainGenerationBlockers({ ...facts.state, manual: true });

  // Only while nothing earlier stops the round: the check reads the latest
  // COMPLETED bracket rounds, which an open round would make stale.
  if (
    facts.stage &&
    isKnockoutSystem(facts.stage.stageSystem) &&
    !isSystem(facts.stage.stageSystem, "PLACEMENT_BRACKET") &&
    facts.state.nextRoundNumber > 1 &&
    blocks.every((b) => b.code !== "PREVIOUS_ROUND_INCOMPLETE" && b.code !== "STAGE_TYPE_MISMATCH")
  ) {
    const layout = await loadKoContinuationBlock({
      tournamentId: tournament.id,
      stageId: facts.stage.activeStage.id,
      team: isSystem(facts.stage.stageSystem, "KNOCKOUT_TEAM"),
      doubleElim: !facts.stage.groupKnockout && tournament.koBracketFormat === "DOUBLE_ELIMINATION",
      koTotalRounds: tournament.koTotalRounds ?? null,
    });
    if (layout) blocks.push(layout);
  }

  // The generator's own refusals (altbach-day FINDING-03 / 09 / 24 / 29), as
  // long as nothing the arbiter cannot accept stops the round before it.
  if (opts.checkGenerator && facts.stage && blocks.every((b) => effectiveDefinition(b).overridable)) {
    const refusal = await opts.checkGenerator([...blocks]);
    if (refusal && !blocks.some((b) => b.code === refusal.code)) blocks.push(refusal);
  }

  const notices = facts.stage ? await loadShortTeamNotices(tournament, facts.state.stageSystem) : [];
  // League WTO port, phase 3: teams of a league division without a participation confirmation (round 1).
  if (facts.stage) notices.push(...(await loadParticipationNotices(tournament, facts.state.nextRoundNumber)));

  return {
    ready: blocks.length === 0,
    nextRoundNumber: facts.stage ? facts.state.nextRoundNumber : null,
    pairingSystem: facts.state.stageSystem,
    blocks,
    manual: {
      // A group's bracket is paired from its slots only.
      ready: facts.stage !== null && !facts.stage.groupKnockout && manualBlocks.every((b) => effectiveDefinition(b).overridable),
      blocks: manualBlocks,
    },
    notices,
  };
}

/**
 * The readiness GET's `checkGenerator`: the POST prelude in preview mode (no
 * write) with every guard block in `blocks` accepted, then the per-type
 * planner in check mode (`checkRoundGeneration`). The block the generator
 * would answer, or null. The prelude reads the request for nothing but its
 * URL's options, so the readiness URL is passed without its query.
 */
export async function checkNextRoundGenerator(args: {
  request: Request;
  id: string;
  session: RoundGenerationSession;
  blocks: readonly BlockInstance[];
}): Promise<BlockInstance | null> {
  const acknowledge = args.blocks
    .map((b) => effectiveDefinition(b).ack)
    .filter((ack): ack is string => ack !== null);
  const url = new URL(args.request.url);
  const prepared = await prepareRoundGeneration({
    request: new Request(`${url.origin}${url.pathname}`),
    id: args.id,
    session: args.session,
    t: await loadRoundTranslators(),
    mode: "preview",
    body: { acknowledge },
  });
  if (!("ctx" in prepared)) return null;
  return checkRoundGeneration(prepared.ctx);
}
