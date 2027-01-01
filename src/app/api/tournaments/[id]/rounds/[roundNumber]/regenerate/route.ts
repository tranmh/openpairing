import { loadFixedBoards, seatPlanned } from "@/lib/pairing/round-generation/seat-plan";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { stageSwissOverridesFromConfig } from "@/lib/stages/stage-pairing-overrides";
import { getTranslations } from "next-intl/server";
import { regenerateRoundSchema } from "@/lib/validations/pairing";
import {
  KEEP_PAIRED_TOURNAMENT_TYPES,
  persistSwissKeepPaired,
  planSwissKeepPaired,
} from "@/lib/pairing/keep-paired-regenerate";
import {
  hasHandMadePairing,
  hasStartedOnlineGame,
  loadRegeneratedRound,
  persistFullRegenerate,
  planFullRegenerate,
} from "@/lib/pairing/regenerate-full";
import { loadRoundTranslators } from "@/lib/pairing/round-generation/context";
import { fireRoundPublishedEmail } from "@/lib/pairing/round-generation/notify";
import {
  isPreviewRequest,
  parsePreviewCommit,
  previewRegeneration,
  previewStaleAnswer,
  verifiedPreviewPlan,
} from "@/lib/pairing/round-generation/preview";
import { loadGenerationInputsDigest } from "@/lib/pairing/round-generation/preview-inputs";
import { isCutSeededScoreStage } from "@/lib/pairing/round-generation/stage-support";
import { logAudit, userActor } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { lockRound } from "@/lib/rounds/lock";
import {
  cutSeededStageBlock,
  fullRegenerateMode,
  handMadeRoundBlock,
  isHandMadeRegenerate,
  regenerateSystemGate,
} from "@/lib/pairing/regenerate-gate";
import { authed, blocked, exit, parseRoundNumber, route, validate } from "@/lib/api/route";
import { ackSearchParams, isAcknowledged, parseAcknowledgements } from "@/lib/blocks/acks";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";

type Params = { id: string; roundNumber: string };

/**
 * Body: optional `{ keepPaired?: boolean }` (`regenerateRoundSchema`).
 * - absent / empty / `keepPaired: false` → full regenerate: every pairing of
 *   the PAIRED round is replaced by a fresh engine run.
 * - `keepPaired: true` → SWISS only, "pair the rest automatically": boards
 *   the arbiter already paired by hand (and requested byes) are kept, the
 *   engine pairs everyone else (see `regenerateSwissKeepPaired`).
 */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/rounds/[roundNumber]/regenerate",
  { ns: "common" },
  async (request, { id, roundNumber: roundNumberStr }) => {
    const tc = await getTranslations("common");
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");
    const { session } = authed(await requireTournamentAccess(id));

    // Body is optional — an empty POST keeps the historical full regenerate.
    let rawBody: unknown = {};
    const text = await request.text();
    if (text.trim() !== "") {
      try {
        rawBody = JSON.parse(text);
      } catch {
        return NextResponse.json(
          { error: tc("validationFailed"), details: [{ message: "Invalid JSON body" }] },
          { status: 400 }
        );
      }
    }
    const parsedBody = validate(regenerateRoundSchema, rawBody, {
      ns: "common",
      key: "validationFailed",
    });
    const keepPaired = parsedBody.keepPaired === true;
    const roundNumber = parseRoundNumber(roundNumberStr);

    // Pairing preview (docs/plans/arbiter-flexibility.md, Phase 5):
    // `?preview=1` shows the regenerated round without writing; a body with
    // `previewHash` commits exactly that. The inputs' digest is read first,
    // so a change landing while the engine runs makes the preview stale.
    const preview = isPreviewRequest(request);
    const commit = preview ? null : parsePreviewCommit(rawBody);
    const inputsDigest = preview || commit ? await loadGenerationInputsDigest(id) : null;

    const tournament = await db.tournament.findUnique({
      where: { id },
    });
    if (!tournament) {
      return NextResponse.json(
        { error: tE("tournamentNotFound") },
        { status: 404 }
      );
    }
    if (keepPaired && !KEEP_PAIRED_TOURNAMENT_TYPES.has(tournament.type)) {
      return NextResponse.json(
        { error: tApi("keepPairedSwissOnly") },
        { status: 400 }
      );
    }

    const round = await db.round.findUnique({
      where: {
        tournamentId_roundNumber: { tournamentId: id, roundNumber },
      },
      // One hand-placed pairing is enough to know the round was (partly) made by hand.
      include: { pairings: { where: { isManual: true }, select: { id: true }, take: 1 } },
    });
    if (!round) {
      return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    }
    // A started online game counts as an entered result for the full
    // regenerate (hasStartedOnlineGame); "pair the rest" keeps it.
    if (round.status !== "PAIRED" || (!keepPaired && (await hasStartedOnlineGame(db, round.id)))) {
      return NextResponse.json(
        { error: tApi("regenerateOnlyWhenPaired") },
        { status: 400 }
      );
    }

    // Per-stage Swiss overrides win over the tournament columns for the stage
    // this round belongs to (same rule as generation in ../route.ts).
    const roundStage = round.stageId
      ? await db.stage.findUnique({
          where: { id: round.stageId },
          select: { config: true, pairingSystem: true, index: true, isPlayoff: true },
        })
      : null;
    const stageSwissOverrides = stageSwissOverridesFromConfig(roundStage?.config);

    // RISK-027: only a Swiss round or a manual-mode round robin (regenerate-gate.ts).
    const { allowed, manualRoundRobin } = regenerateSystemGate(tournament, roundStage);
    if (!allowed) {
      return NextResponse.json(
        { error: tApi("regenerateSwissOnly"), code: "REGENERATE_SWISS_ONLY" },
        { status: 400 }
      );
    }

    // A round of a cut-seeded stage stays in the editor (cutSeededStageBlock).
    if (
      round.stageId &&
      roundStage &&
      roundStage.index > 0 &&
      (await isCutSeededScoreStage({ id: round.stageId, ...roundStage }, true))
    ) {
      const stageBlock = cutSeededStageBlock();
      if (!preview) blocked(stageBlock, id);
      return previewRegeneration({
        id,
        t: await loadRoundTranslators(),
        roundNumber,
        planned: null,
        blockers: [stageBlock],
        acks: new Set<string>(),
        options: { manual: false, bracket: null, engine: null, acknowledge: [], regenerate: { roundNumber, keepPaired } },
        inputsDigest: inputsDigest!,
      });
    }

    // A round with pairings made by hand is never replaced silently
    // (handMadeRoundBlock). This is the pre-read; the full regenerate decides
    // again under the round lock (a pairing placed by hand meanwhile must not
    // be replaced silently). `?ack=` is the query spelling of `acknowledge` (acks.ts).
    const handMade = isHandMadeRegenerate(keepPaired, round);
    const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body: rawBody });
    const handMadeBlock = handMadeRoundBlock(roundNumber);
    const handMadeOpen = handMade && !isAcknowledged(handMadeBlock, acks);
    if (handMadeOpen && !preview) blocked(handMadeBlock, id);

    const t = await loadRoundTranslators();
    const options = {
      manual: false,
      bracket: null,
      engine: null,
      acknowledge: [...acks].sort(),
      regenerate: { roundNumber, keepPaired },
    };
    const planRegenerate = async () =>
      seatPlanned(
        keepPaired
          ? await planSwissKeepPaired({ tournament, round, stageSwissOverrides, t })
          : await planFullRegenerate({ tournament, round, stageSwissOverrides, t, swiss: !manualRoundRobin }),
        await loadFixedBoards(id),
        null,
        id,
      );

    if (preview) {
      return previewRegeneration({
        id,
        t,
        roundNumber,
        // An unaccepted hand-made block: reported, nothing planned.
        planned: handMadeOpen ? null : await planRegenerate(),
        blockers: handMade ? [handMadeBlock] : [],
        acks,
        options,
        inputsDigest: inputsDigest!,
      });
    }

    let plan;
    if (commit) {
      // Exactly the previewed rows, or nothing: the engine does not run again.
      plan = verifiedPreviewPlan({ id, commit, options, inputsDigest: inputsDigest! });
      if (!plan || plan.generator !== "swiss-regenerate" || plan.variant !== (keepPaired ? "keep-paired" : "full")) {
        return previewStaleAnswer(id, t);
      }
    } else {
      const planned = await planRegenerate();
      if (!planned.ok) return planned.response;
      plan = planned.plan;
    }

    if (keepPaired) {
      return await persistSwissKeepPaired({ tournament, round, session, t }, plan);
    }

    // Full regenerate: the round's rows are replaced by the plan's under the
    // round lock.

    await createAutoBackup(id, "PAIRING_REGENERATED", roundNumber);
    const pushBefore = await snapshotRoundPush(round.id);

    await db.$transaction(async (tx) => {
      // Round lock first (global lock order, src/lib/rounds/lock.ts), so the
      // rebuild serializes with result writers of this round; the PAIRED
      // check above is repeated on the status as locked (same 400; the exit
      // rolls back).
      const lockedStatus = await lockRound(tx, round.id);
      // Deleted while this waited: the pre-check's 404 (not a P2025 500).
      if (lockedStatus === null) {
        exit(NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 }));
      }
      if (lockedStatus !== "PAIRED" || (await hasStartedOnlineGame(tx, round.id))) {
        exit(
          NextResponse.json(
            { error: tApi("regenerateOnlyWhenPaired") },
            { status: 400 }
          ),
        );
      }
      // The hand-made decision as of the lock (hasHandMadePairing).
      const handMadeLocked = await hasHandMadePairing(tx, round.id);
      if (handMadeLocked && !isAcknowledged(handMadeBlock, acks)) blocked(handMadeBlock, id);
      if (handMadeLocked) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(session),
            type: "BLOCK_OVERRIDDEN",
            entity: { type: "round", id: String(roundNumber) },
            meta: { block: "REGENERATE_HAND_MADE_ROUND", action: "regenerate", roundNumber },
          },
          tx,
        );
      }
      const { previousPairings, newPairings } = await persistFullRegenerate(tx, { tournament, round, plan });

      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "ROUND_REGENERATED",
          entity: { type: "round", id: String(roundNumber) },
          before: { pairingCount: previousPairings.length, pairings: previousPairings },
          after: { pairingCount: newPairings.length, pairings: newPairings },
          meta: { roundNumber, mode: fullRegenerateMode(manualRoundRobin) },
        },
        tx,
      );
    }, ROUND_WRITE_TX);
    fireRoundChanged(pushBefore, round.id);

    // The players are told their new pairings, as after keep-paired: the
    // email here, the push through the change flow above (a "paired" push on
    // top of it would notify every follower twice).
    fireRoundPublishedEmail(round.id);
    return NextResponse.json(await loadRegeneratedRound(round.id));
  },
);
