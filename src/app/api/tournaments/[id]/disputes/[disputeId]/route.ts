import { NextResponse } from "next/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { logAudit, userActor } from "@/lib/audit";
import { getTranslations } from "next-intl/server";
import { applyDisputeFinalResult, lockRoundForResultWrite } from "@/lib/results/apply";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { syncKoTiebreaks } from "@/lib/pairing/round-generation/ko-tiebreak-auto";
import { disputeResolutionSchema as schema, type DisputeResolution } from "@/lib/validations/dispute";
import { koOutcomeChangeBlock, snapshotKoOutcome } from "@/lib/results/ko-later-round";
import { authed, blocked, exit, route } from "@/lib/api/route";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { fireMatchResult } from "@/lib/push/change";
import { completeRoundAfterReport, logReport, settleReportOfDispute, type DirectorEntryReportChange } from "@/lib/league/match-report-apply";

type Params = { id: string; disputeId: string };

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/disputes/[disputeId]",
  { ns: "apiError" },
  async (request, { id, disputeId }) => {
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");

    const auth = authed(await requireTournamentAccess(id));

    // A malformed or invalid body answers 400 invalidRequest (pinned by
    // state-machine.test.ts). Everything after the parse — the reads and the
    // transaction — throws into route(): a database failure, e.g. a lock-wait
    // timeout (P2028), is a 500 with the admin alert, not a 400.
    let body: DisputeResolution;
    try {
      body = schema.parse(await request.json());
    } catch (error) {
      console.error("[dispute resolve] invalid body:", error);
      return NextResponse.json({ error: tE("invalidRequest") }, { status: 400 });
    }

    const dispute = await db.resultDispute.findUnique({
      where: { id: disputeId },
      include: {
        // ResultDispute has no direct tournamentId — the tenant association
        // chains through pairing.round (individual) or
        // boardPairing.teamPairing.round (team). Without this check, an
        // ARBITER who owns tournament A could PATCH a dispute that lives
        // under tournament B and tamper with B's game results.
        pairing: { include: { round: { select: { tournamentId: true, roundNumber: true } } } },
        boardPairing: {
          include: {
            teamPairing: {
              select: {
                id: true,
                roundId: true,
                round: { select: { tournamentId: true, roundNumber: true } },
                // Team leagues (Phase 5 review m12): the match's report this
                // decision moves — read with the dispute, no extra query.
                reportStatus: true,
              },
            },
          },
        },
      },
    });
    if (!dispute) return NextResponse.json({ error: tApi("disputeNotFound") }, { status: 404 });

    const disputeTournamentId =
      dispute.pairing?.round.tournamentId ??
      dispute.boardPairing?.teamPairing.round.tournamentId ??
      null;
    const roundId = dispute.pairing?.roundId ?? dispute.boardPairing?.teamPairing.roundId ?? null;
    const roundNumber = dispute.pairing?.round.roundNumber ?? dispute.boardPairing?.teamPairing.round.roundNumber ?? null;
    if (disputeTournamentId !== id || !roundId) {
      // 404 (not 403) so we don't leak existence of cross-tournament disputes.
      return NextResponse.json({ error: tApi("disputeNotFound") }, { status: 404 });
    }

    // An encounter's outcome follows from its single games: the arbiter
    // corrects the game in the pairings, then decides the dispute without a result.
    if (body.finalResult && dispute.pairing?.encounterResults != null) {
      return NextResponse.json({ error: tApi("encounterGameRequired") }, { status: 409 });
    }

    let reportChange: DirectorEntryReportChange | null = null;
    const completed = await db.$transaction(async (tx) => {
      // First: the round lock (global lock order, src/lib/rounds/lock.ts) —
      // the dispute row and the disputed game live under the round, and the
      // result write must serialize with every other result writer of it.
      // Every decision takes it, so two arbiters deciding this dispute run
      // one after the other and the status re-read below is the committed
      // one (re-resolving a settled dispute stays allowed; the audit's
      // `before` then names the status it replaced).
      const lockedRound = await lockRoundForResultWrite(tx, roundId);
      const locked = await tx.resultDispute.findUnique({
        where: { id: disputeId },
        select: { status: true },
      });
      // The round (and with it the game and this dispute) was deleted while
      // this decision waited: the pre-check's 404, not a P2025 500.
      if (lockedRound === null || !locked) {
        exit(NextResponse.json({ error: tApi("disputeNotFound") }, { status: 404 }));
      }
      const statusBefore = locked.status;

      await tx.resultDispute.update({
        where: { id: disputeId },
        data: {
          status: body.status,
          resolution: body.resolution,
          resolvedAt: new Date(),
          resolvedByUserId: auth.session.user.id,
        },
      });

      let completedRound = false;
      if (body.status === "RESOLVED" && body.finalResult) {
        // Writes the result; a team board also recomputes the parent match
        // score and the round's status (see applyDisputeFinalResult).
        // A decided knockout match must keep its winner while a later round
        // was paired from it (FINDING-05): refused, rolled back.
        const koSnapshot = await snapshotKoOutcome(tx, roundId);
        completedRound = await applyDisputeFinalResult(tx, dispute, body.finalResult);
        const koBlock = await koOutcomeChangeBlock(tx, koSnapshot);
        if (koBlock) blocked(koBlock, id);
      }

      await logAudit(
        {
          tournamentId: id,
          actor: userActor(auth.session),
          type: "DISPUTE_RESOLVED",
          entity: { type: "dispute", id: disputeId },
          before: { status: statusBefore },
          after: { status: body.status, finalResult: body.finalResult ?? null },
          meta: { resolution: body.resolution.slice(0, 200) },
        },
        tx,
      );
      // Team leagues (Phase 5; review m12): a decision on a board of a match
      // with a captain report moves the report — whoever raised the dispute
      // (`settleReportOfDispute`: a changed board is the director's entry; the
      // last open dispute of a DISPUTED report decided approves it). A report
      // status other than OPEN exists only in league mode (a push writes OPEN
      // elsewhere); an OPEN match has no report to move — nothing more is read
      // or written (unchanged path).
      const teamMatch = dispute.boardPairing?.teamPairing;
      const match = teamMatch && teamMatch.reportStatus !== undefined && teamMatch.reportStatus !== "OPEN" ? teamMatch : undefined;
      if (match) {
        const boardChanged = body.status === "RESOLVED" && body.finalResult !== undefined && body.finalResult !== null;
        reportChange = await settleReportOfDispute(tx, { matchId: match.id, roundId, userId: auth.session.user.id ?? null, now: new Date(), boardChanged });
        if (reportChange && roundNumber !== null) {
          await logReport(tx, {
            tournamentId: id,
            actor: userActor(auth.session),
            matchId: match.id,
            roundNumber,
            step: reportChange.after === "APPROVED" ? "approved" : reportChange.after === "DISPUTED" ? "disputed" : "corrected",
            action: reportChange.after === "APPROVED" ? "approve" : "correct",
            before: reportChange.before,
            after: reportChange.after,
            via: "dispute",
          });
        }
        // The report decided now may have been the last thing holding the
        // round open (Phase 5 review M1): complete it here, under the lock.
        if (reportChange && lockedRound !== null) {
          const nowStatus = await tx.round.findUniqueOrThrow({ where: { id: roundId }, select: { status: true } });
          if (await completeRoundAfterReport(tx, roundId, nowStatus.status)) completedRound = true;
        }
      }
      return completedRound;
    });

    // A RESOLVED dispute with a finalResult may have changed a round's
    // completion state (including reopening a COMPLETED round when the new
    // result is NOT_PLAYED) — mirror the round results PATCH and keep the
    // tournament's own status in sync.
    if ((body.status === "RESOLVED" && body.finalResult) || completed) {
      await syncTournamentStatus(id);
    }
    if (dispute.pairing) await syncKoTiebreaks(id, dispute.pairing.round.roundNumber);
    if (completed && roundNumber !== null) fireNextRoundPaired(id, roundNumber);
    const change = reportChange as DirectorEntryReportChange | null;
    if (change?.after === "APPROVED") {
      fireMatchResult(roundId, { homeTeamId: change.homeTeamId, awayTeamId: change.awayTeamId, score: `${change.homeScore} : ${change.awayScore}` }, "approved");
    }

    return NextResponse.json({ ok: true });
  },
);
