import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { authed, exit, parseBody, route } from "@/lib/api/route";
import { lateEntryConflictResponse, requireLateEntryOk } from "@/lib/api/late-entry";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";
import { revokeFideMode } from "@/lib/fide-mode";
import { applyMissedRounds } from "@/lib/late-entry/apply";
import { decideLateEntry } from "@/lib/late-entry/check";
import { loadLateEntryContext } from "@/lib/late-entry/context";
import {
  LATE_ENTRY_RESULTS,
  fideAllowedLateEntryResults,
  missedRoundsBodySchema,
  type LateEntryResult,
} from "@/lib/late-entry/missed-rounds";
import { getTranslations } from "next-intl/server";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

/**
 * The missed rounds of an existing player (docs/plans/arbiter-flexibility.md,
 * Phase 4): the arbiter forgot them when adding a late entrant, or chose
 * wrongly. GET lists the completed rounds of the stage in effect with the
 * player's bye there (or none) and whether the player has a game there;
 * PUT adds, changes (`result`) or removes (`result: null`) byes.
 */
type Params = { id: string; playerId: string };

async function playerOr404(id: string, playerId: string) {
  const player = await db.player.findUnique({
    where: { id: playerId, tournamentId: id },
    select: { id: true, name: true },
  });
  if (!player) {
    const tApi = await getTranslations("tournamentApi");
    exit(NextResponse.json({ error: tApi("playerNotFound") }, { status: 404 }));
  }
  return player;
}

/** The player's rows in the tournament's rounds: bye result per round, rounds with a game. */
async function playerRounds(id: string, playerId: string) {
  const rows = await db.pairing.findMany({
    where: {
      round: { tournamentId: id },
      OR: [{ whitePlayerId: playerId }, { blackPlayerId: playerId }],
    },
    select: { blackPlayerId: true, result: true, round: { select: { roundNumber: true } } },
  });
  const byes = new Map<number, LateEntryResult>();
  const gameRounds = new Set<number>();
  for (const r of rows) {
    if (r.blackPlayerId === null) {
      if ((LATE_ENTRY_RESULTS as readonly string[]).includes(r.result)) {
        byes.set(r.round.roundNumber, r.result as LateEntryResult);
      }
    } else gameRounds.add(r.round.roundNumber);
  }
  return { byes, gameRounds };
}

export const GET = route<Params>(
  "GET /api/tournaments/[id]/players/[playerId]/missed-rounds",
  { ns: "common" },
  async (_request, { id, playerId }) => {
    authed(await requireTournamentReadAccess(id));
    await playerOr404(id, playerId);
    const ctx = await loadLateEntryContext(id, "player");
    const { byes, gameRounds } = await playerRounds(id, playerId);
    const completed = ctx?.situation.completedRounds ?? [];
    return NextResponse.json({
      kind: ctx?.situation.kind ?? "before-start",
      editable: ctx?.situation.kind === "byes",
      allowedResults:
        ctx?.fideMode === "ACTIVE" ? fideAllowedLateEntryResults(ctx.pointsForRequestedBye) : [...LATE_ENTRY_RESULTS],
      fideMode: ctx?.fideMode ?? "NONE",
      rounds: completed.map((roundNumber) => ({
        roundNumber,
        result: byes.get(roundNumber) ?? null,
        hasGame: gameRounds.has(roundNumber),
      })),
    });
  },
);

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/players/[playerId]/missed-rounds",
  { ns: "common", onError: lateEntryConflictResponse },
  async (request, { id, playerId }) => {
    const { session } = authed(await requireTournamentAccess(id));
    const player = await playerOr404(id, playerId);
    const body = await parseBody(request, missedRoundsBodySchema, { ns: "common", key: "validationFailed" });

    const ctx = await loadLateEntryContext(id, "player");
    const { gameRounds } = await playerRounds(id, playerId);
    const decision = await requireLateEntryOk(
      ctx
        ? decideLateEntry({ ctx, missedRounds: body.missedRounds, gameRounds, acks: parseAcknowledgements({ searchParams: ackSearchParams(request), body }) })
        : { kind: "invalid", violation: { key: "missedRoundsNotApplicable", params: {} } },
      id,
    );

    // A write into completed rounds: backed up first, like every result edit.
    await createAutoBackup(id, decision.fideRevoke ? "BLOCK_OVERRIDE" : "MISSED_ROUNDS_EDITED");

    const changes = await db.$transaction(async (tx) => {
      // Rounds locked first inside the writer; the Tournament row (revoke) last.
      const changes = await applyMissedRounds(tx, { tournamentId: id, playerId, changes: body.missedRounds });
      if (changes.length > 0) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(session),
            type: "PLAYER_UPDATED",
            entity: { type: "player", id: playerId },
            meta: { name: player.name, missedRounds: changes },
          },
          tx,
        );
      }
      if (decision.fideRevoke) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(session),
            type: "BLOCK_OVERRIDDEN",
            entity: { type: "player", id: playerId },
            meta: { block: "LATE_ENTRY_FIDE_BYE", action: "editMissedRounds" },
          },
          tx,
        );
        await revokeFideMode(tx, id, userActor(session), "LATE_ENTRY_BYE");
      }
      return changes;
    }, ROUND_WRITE_TX);

    return NextResponse.json({ missedRounds: changes });
  },
);
