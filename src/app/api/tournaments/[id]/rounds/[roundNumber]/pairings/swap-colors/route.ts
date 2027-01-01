import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { swapColorsSchema } from "@/lib/validations/pairing";
import {
  requireTournamentAccess,
  requireConfigPermission,
} from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { assertFideModeAllows, revokeFideMode } from "@/lib/fide-mode";
import {
  mirrorEncounterResults,
  mirrorResultForColorSwap,
  roundIsFullyResulted,
} from "@/lib/pairing/color-swap";
import { isTeamSystem } from "@/lib/tournament-types";
import { isBracketRound, loadStagePairingSystem } from "@/lib/results/round-system";
import { authed, blocked, exit, parseRoundNumber, pass, route, validate } from "@/lib/api/route";
import { PAIRING_ONLINE_GAME, startedOnlineGamesBlock } from "@/lib/pairing/manual-edit-reads";
import { lockRoundForResultWrite } from "@/lib/results/apply";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { fireRoundChanged, snapshotRoundPush } from "@/lib/push/change";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { loadRound } from "@/lib/rounds/load-round";

type Params = { id: string; roundNumber: string };

/**
 * Rounds this narrow correction does NOT cover.
 *
 * - Team formats (`SWISS_TEAM`, `RR_TEAM`, `KNOCKOUT_TEAM`) keep their games on
 *   `BoardPairing`, and colors there are dictated by the DSB board-order rules
 *   (a home/away alternation across the whole match) — flipping a single board
 *   would desynchronize the match, so it is a separate feature.
 * - A bracket round (`isBracketRound`: a `KNOCKOUT` round, the knockout stage
 *   or placement bracket of a Swiss / round-robin / WAM pipeline, a tiebreak
 *   sub-round): colours are derived from the bracket slot and alternate
 *   across the games of a match; a lone flip would contradict the bracket.
 *   Decided by the round's own system, like the other round actions — not by
 *   the tournament type (a Swiss tournament's appended knockout stage keeps
 *   `type: "SWISS"`). Except an Armageddon: Black has draw odds there and the
 *   arbiter says who gets them (decision 2026-12-30), before the game only
 *   (`armageddonPlayed`).
 *
 * Score rounds of `SWISS`, `ROUND_ROBIN` and `WAM` (groups) are supported.
 */
async function swapUnsupported(
  tournamentType: string,
  round: Parameters<typeof isBracketRound>[0] & { stageId?: string | null },
): Promise<boolean> {
  if (isTeamSystem(tournamentType)) return true;
  if (round.koTiebreakStage === "ARMAGEDDON") return false;
  return isBracketRound({ ...round, stagePairingSystem: await loadStagePairingSystem(db, round) }, tournamentType);
}

/** The colours of an Armageddon decide a draw: once a result is entered they stand. */
function armageddonPlayed(
  round: { koTiebreakStage?: string | null },
  targets: readonly { result: string }[],
): boolean {
  return round.koTiebreakStage === "ARMAGEDDON" && targets.some((p) => p.result !== "NOT_PLAYED");
}

/**
 * The 400 for swap targets that are not all swappable games of this round:
 * an id outside the round (or removed meanwhile), or a bye — a bye has no
 * second seat, so the whole request is rejected rather than silently skipping
 * the row, and the caller never believes a swap happened. `null` when every
 * target is swappable.
 */
function swapTargetsError(
  uniqueIds: readonly string[],
  targets: readonly { id: string; blackPlayerId: string | null }[],
  tApi: Awaited<ReturnType<typeof getTranslations<"tournamentApi">>>,
): Response | null {
  if (targets.length !== uniqueIds.length) {
    const found = new Set(targets.map((p) => p.id));
    const missing = uniqueIds.find((pid) => !found.has(pid)) ?? "";
    return NextResponse.json(
      { error: tApi("pairingNotInRound", { pairingId: missing }) },
      { status: 400 },
    );
  }
  if (targets.some((p) => p.blackPlayerId === null)) {
    return NextResponse.json(
      { error: tApi("cannotSwapColorsOnBye") },
      { status: 400 },
    );
  }
  return null;
}

/**
 * POST — swap White/Black on one or more games of a PAIRED or IN_PROGRESS
 * round (docs/qa/pairing-color-correction.md).
 *
 * Why this exists next to the structural pairing editor: an arbiter who
 * reopens a COMPLETED round (status → IN_PROGRESS) to fix a mis-recorded
 * board cannot use that editor, which is hard-gated on `status === "PAIRED"`.
 * Unlocking the whole editor on a reopened round would let players be moved
 * between boards after their games were played; this route only flips the two
 * seats of an existing game.
 *
 * `Pairing.result` is white-relative, so the stored result is mirrored with
 * the seats — no player's score changes. If the round was fully resulted
 * (i.e. it was only reopened to correct the colors) it is re-locked to
 * COMPLETED in the same transaction, mirroring the auto-complete branch of
 * the round PATCH handler.
 */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/rounds/[roundNumber]/pairings/swap-colors",
  { ns: "common" },
  async (request, { id, roundNumber: roundNumberStr }) => {
    const tApi = await getTranslations("tournamentApi");
    const { permission, session } = authed(await requireTournamentAccess(id));
    // Rewriting the colors of a played game rewrites the record of the round —
    // config-level, exactly like reopening it. OPERATIONS collaborators are
    // blocked.
    pass(await requireConfigPermission(permission));

    const roundNumber = parseRoundNumber(roundNumberStr);

    const round = await db.round.findUnique({
      where: { tournamentId_roundNumber: { tournamentId: id, roundNumber } },
      include: { pairings: true },
    });
    if (!round) {
      return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    }

    // Deleted between the guard and this read (its rounds go with it): a 404
    // like the round's, never the 500 of a `findUniqueOrThrow`.
    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { id: true, type: true, fideMode: true },
    });
    if (!tournament) {
      const tErr = await getTranslations("apiError");
      return NextResponse.json(
        { error: tErr("tournamentNotFound") },
        { status: 404 },
      );
    }
    if (await swapUnsupported(tournament.type, round)) {
      return NextResponse.json(
        { error: tApi("swapColorsNotSupportedForType") },
        { status: 400 },
      );
    }

    // PAIRED (not started) or IN_PROGRESS (typically freshly reopened).
    // A COMPLETED round must be reopened first — that action is audited and
    // permission-checked in its own right.
    if (round.status !== "PAIRED" && round.status !== "IN_PROGRESS") {
      return NextResponse.json(
        { error: tApi("swapColorsRoundNotEditable") },
        { status: 400 },
      );
    }

    const body = await request.json().catch(() => null);
    const { pairingIds, breakGlass } = validate(swapColorsSchema, body ?? {}, {
      ns: "common",
      key: "validationFailed",
    });
    const uniqueIds = [...new Set(pairingIds)];

    // Friendly early answer; the transaction re-reads the targets under the
    // round lock and decides on those (see below).
    const targets = await db.pairing.findMany({
      where: { id: { in: uniqueIds }, roundId: round.id },
      include: PAIRING_ONLINE_GAME,
    });
    const targetError = swapTargetsError(uniqueIds, targets, tApi);
    if (targetError) return targetError;
    const armageddonAnswer = () =>
      NextResponse.json({ error: tApi("swapColorsArmageddonPlayed") }, { status: 400 });
    if (armageddonPlayed(round, targets)) return armageddonAnswer();
    // Online play: a game played in the browser (started, not aborted) keeps
    // its seats — its moves and clocks belong to them. The block of a locked game.
    const onlineBlock = await startedOnlineGamesBlock(id, roundNumber, targets);
    if (onlineBlock) blocked(onlineBlock, id);

    // FIDE Mode hard lock: colors are pairing output governed by C.04, so a
    // manual flip is blocked while ACTIVE. `breakGlass: true` irreversibly
    // revokes the mode (inside the swap transaction) and proceeds; otherwise
    // this throws 409 + FIDE_MODE_LOCKED, which route() answers with the
    // ApiError's status and code.
    const fideModeRevoke = assertFideModeAllows(
      tournament,
      "MANUAL_PAIRING",
      breakGlass === true,
    );

    await createAutoBackup(id, "PAIRING_EDITED", roundNumber);
    const pushBefore = await snapshotRoundPush(round.id);

    let relocked = false;
    let detachedBroadcastGames = 0;

    await db.$transaction(async (tx) => {
      // First, like every result writer of the round: the relock below reads
      // the round's results, and taking the round row before any pairing row
      // keeps the lock order of a concurrent result PATCH (no deadlock).
      const roundStatusBefore = await lockRoundForResultWrite(tx, round.id);
      // Deleted while this waited: the pre-check's 404 (not a P2025 500).
      if (roundStatusBefore === null) {
        exit(NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 }));
      }
      // A result writer may have committed while this swap waited for the
      // lock: decide on the round status and the games as they are now, not
      // on the reads above — otherwise a result entered on the swapped game
      // in between is overwritten with the stale mirrored value. The exits
      // roll the transaction back.
      if (roundStatusBefore !== "PAIRED" && roundStatusBefore !== "IN_PROGRESS") {
        exit(
          NextResponse.json(
            { error: tApi("swapColorsRoundNotEditable") },
            { status: 400 },
          ),
        );
      }
      const lockedTargets = await tx.pairing.findMany({
        where: { id: { in: uniqueIds }, roundId: round.id },
        include: PAIRING_ONLINE_GAME,
      });
      const lockedTargetError = swapTargetsError(uniqueIds, lockedTargets, tApi);
      if (lockedTargetError) exit(lockedTargetError);
      if (armageddonPlayed(round, lockedTargets)) exit(armageddonAnswer());
      // A game started on the Online tab meanwhile: the block, rolled back.
      const lockedOnlineBlock = await startedOnlineGamesBlock(id, roundNumber, lockedTargets, tx);
      if (lockedOnlineBlock) blocked(lockedOnlineBlock, id);

      const swaps = lockedTargets.map((p) => ({
        pairingId: p.id,
        whiteBefore: p.whitePlayerId,
        blackBefore: p.blackPlayerId,
        resultBefore: p.result,
        resultAfter: mirrorResultForColorSwap(p.result),
      }));

      for (const p of lockedTargets) {
        const encounterResults = mirrorEncounterResults(p.encounterResults);
        await tx.pairing.update({
          where: { id: p.id },
          data: {
            // `blackPlayerId` is non-null here — the bye guard above rejected
            // every pairing without an opponent.
            whitePlayerId: p.blackPlayerId!,
            blackPlayerId: p.whitePlayerId,
            result: mirrorResultForColorSwap(p.result),
            ...(encounterResults ? { encounterResults } : {}),
            // A tiebreak game stays the bracket's own: no hand-made layout.
            ...(round.koTiebreakStage ? {} : { isManual: true }),
          },
        });
      }

      // A matched live game is keyed to the seats it was matched on; after the
      // flip the link is no longer trustworthy, so detach it back to UNMATCHED
      // and let the arbiter (or the next ingest pass) re-match it.
      const detached = await tx.broadcastGame.updateMany({
        where: { pairingId: { in: lockedTargets.map((p) => p.id) } },
        data: { pairingId: null, status: "UNMATCHED" },
      });
      detachedBroadcastGames = detached?.count ?? 0;

      // Re-lock a round that was reopened only to fix the colors: mirroring
      // never removes a result, so "everything resulted" ⇒ COMPLETED, the same
      // rule the result-entry path applies.
      const afterPairings = await tx.pairing.findMany({
        where: { roundId: round.id },
        select: { result: true },
      });
      if (roundIsFullyResulted(afterPairings)) {
        await tx.round.update({
          where: { id: round.id },
          data: { status: "COMPLETED" },
        });
        relocked = true;
      }

      // The FIDE break-glass revoke writes the Tournament row: after the
      // swapped pairings, which take the key share of their players (global
      // lock order, src/lib/rounds/lock.ts: Player rows before the
      // Tournament row). Its audit entry still precedes the swap's.
      if (fideModeRevoke) {
        await revokeFideMode(
          tx,
          id,
          userActor(session),
          "MANUAL_PAIRING",
        );
      }

      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "PAIRING_EDITED_MANUALLY",
          entity: { type: "round", id: String(roundNumber) },
          meta: {
            roundNumber,
            action: "COLOR_SWAP",
            roundStatusBefore,
            relocked,
            detachedBroadcastGames,
            swaps,
          },
        },
        tx,
      );
    }, ROUND_WRITE_TX);
    fireRoundChanged(pushBefore, round.id);

    // Re-locking the final round can finish the tournament again (and a
    // no-relock swap must not leave a stale status behind).
    await syncTournamentStatus(id);
    // The relock completed the round (it was not COMPLETED under the lock).
    if (relocked) fireNextRoundPaired(id, roundNumber);

    // The round shape of the round GET / PATCH, without the team matches
    // (src/lib/rounds/load-round.ts).
    const updatedRound = await loadRound(id, roundNumber, { teamMatches: false });
    return NextResponse.json(updatedRound);
  },
);
