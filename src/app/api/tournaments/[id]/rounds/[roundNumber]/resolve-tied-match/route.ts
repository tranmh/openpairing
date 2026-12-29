import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import type { ManualResolutionEntry } from "@/lib/knockout";
import { resolveTiedMatchSchema as bodySchema } from "@/lib/validations/pairing";
import { lockRound } from "@/lib/rounds/lock";
import { koOutcomeChangeBlock, snapshotKoOutcome } from "@/lib/results/ko-later-round";
import { authed, blocked, exit, parseBody, parseRoundNumber, route } from "@/lib/api/route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string; roundNumber: string };

/**
 * Arbiter manually picks the advancer for a tied KO match. Used when the
 * tournament policy is MANUAL, or when an auto-policy chain has been
 * exhausted (rare — Armageddon decides). The choice is appended to the
 * round's `koManualResolutions` JSON. Audited.
 *
 * Re-running POST with the same `slotNumber` overwrites the prior choice
 * for that slot. POSTing different slots accumulates resolutions.
 */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/rounds/[roundNumber]/resolve-tied-match",
  { ns: "apiError" },
  async (request, { id, roundNumber: roundNumberStr }) => {
    const tTournamentApi = await getTranslations("tournamentApi");
    const { session } = authed(await requireTournamentAccess(id));

    const roundNumber = parseRoundNumber(roundNumberStr);

    const { slotNumber, winnerId } = await parseBody(request, bodySchema, {
      ns: "apiError",
      key: "invalidInput",
    });

    const round = await db.round.findUnique({
      where: { tournamentId_roundNumber: { tournamentId: id, roundNumber } },
      include: { pairings: true, teamPairings: true },
    });
    if (!round) {
      return NextResponse.json(
        { error: tTournamentApi("noCompletedRoundToAdvance") },
        { status: 404 },
      );
    }

    // Validate: a pairing exists at this slot in this round, and the chosen
    // winner is one of its players (or one of its team ids).
    const pairing = round.pairings.find((p) => p.koBracketSlot === slotNumber);
    const teamPairing = round.teamPairings.find(
      (tp) => tp.koBracketSlot === slotNumber,
    );
    if (!pairing && !teamPairing) {
      return NextResponse.json(
        { error: tTournamentApi("koTiedMatchNotFound") },
        { status: 404 },
      );
    }
    const isPlayerInMatch = pairing
      ? winnerId === pairing.whitePlayerId || winnerId === pairing.blackPlayerId
      : teamPairing!.homeTeamId === winnerId ||
        teamPairing!.awayTeamId === winnerId;
    if (!isPlayerInMatch) {
      return NextResponse.json(
        { error: tTournamentApi("koResolutionWinnerNotInMatch") },
        { status: 400 },
      );
    }

    const next = await db.$transaction(async (tx) => {
      // Round lock first, then re-read the stored resolutions: a concurrent
      // resolve of another slot of this round has committed by then, so the
      // merge below keeps its pick instead of writing over it.
      const lockedStatus = await lockRound(tx, round.id);
      const locked = await tx.round.findUnique({
        where: { id: round.id },
        select: { koManualResolutions: true },
      });
      // Deleted while this waited: the pre-check's 404 (not a P2025 500).
      if (lockedStatus === null || !locked) {
        exit(
          NextResponse.json(
            { error: tTournamentApi("noCompletedRoundToAdvance") },
            { status: 404 },
          ),
        );
      }
      // Merge into existing resolutions, replacing any prior entry for the
      // same slot. Stored on Round.koManualResolutions as JSON.
      const stored = locked.koManualResolutions;
      const existing = Array.isArray(stored)
        ? (stored as unknown as ManualResolutionEntry[])
        : [];
      const filtered = existing.filter((r) => r.slotNumber !== slotNumber);
      const merged: ManualResolutionEntry[] = [
        ...filtered,
        { slotNumber, winnerId },
      ];

      // Another pick for a match a later round was already paired from would
      // leave the wrong player in it (FINDING-05): refused, rolled back.
      const koSnapshot = await snapshotKoOutcome(tx, round.id);
      await tx.round.update({
        where: { id: round.id },
        data: { koManualResolutions: merged as unknown as object },
      });
      const koBlock = await koOutcomeChangeBlock(tx, koSnapshot);
      if (koBlock) blocked(koBlock, id);

      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "RESULT_OVERRIDDEN",
          entity: { type: "round", id: String(roundNumber) },
          meta: {
            reason: "ko_tied_manual_resolve",
            roundNumber,
            slotNumber,
            winnerId,
          },
        },
        tx,
      );
      return merged;
    }, ROUND_WRITE_TX);

    return NextResponse.json({ resolutions: next }, { status: 200 });
  },
);
