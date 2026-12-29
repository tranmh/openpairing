import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { exclusionPutSchema } from "@/lib/validations/pairing";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { lockRound } from "@/lib/rounds/lock";
import { exclusionsRoundStarted, exclusionsTakeEffect } from "@/lib/pairing/exclusions-policy";
import { previewActiveStage } from "@/lib/stages/ensure-stage";
import { effectiveSystem } from "@/lib/tournament-types";
import type { ExcludedRoundStatus, Prisma, Tournament } from "@/generated/prisma/client";
import { authed, blocked, exit, parseBody, parseRoundNumber, route } from "@/lib/api/route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string; roundNumber: string };

/**
 * The system the round is paired by: the one recorded on it, else its
 * stage's, else the stage being played (a placeholder made before its round
 * is paired; read without writing, as the readiness GET does), else the
 * tournament type's.
 */
async function roundSystem(
  tournament: Pick<Tournament, "id" | "type" | "status" | "rounds">,
  round: { pairingSystem: string | null; stageId: string | null },
): Promise<string> {
  if (round.pairingSystem) return round.pairingSystem;
  if (round.stageId) {
    const stage = await db.stage.findUnique({ where: { id: round.stageId }, select: { pairingSystem: true } });
    if (stage) return stage.pairingSystem;
  }
  try {
    return (await previewActiveStage(tournament)).stage.pairingSystem;
  } catch {
    // No resolvable stage (a broken pipeline is reported by generation): the type decides.
    return effectiveSystem(tournament);
  }
}

/** A status the pairing reads: the player is left out of the round. */
function takesEffect(status: ExcludedRoundStatus): boolean {
  return status === "AUTO" || status === "APPROVED";
}

/**
 * The arbiter's save of a round's exclusions (`playerIds` = the players to
 * leave out). The arbiter's own rows are replaced; a player's own bye request
 * (`requestedBy: PLAYER`) is never deleted, so its note and time survive:
 *
 * - listed: approved (PENDING / REJECTED → APPROVED), an approved one kept;
 * - not listed and approved: the arbiter took it back → REJECTED (the player
 *   sees it in the portal instead of the request vanishing);
 * - not listed and PENDING, but shown to the arbiter (`shownPending`, the
 *   dialog shows a pending request ticked): the arbiter unticked it →
 *   REJECTED;
 * - not listed and PENDING, not shown / REJECTED: left as it is — a request
 *   that came in while the arbiter's dialog was open is not decided by this
 *   save.
 */
async function saveExclusions(
  tx: Prisma.TransactionClient,
  roundId: string,
  playerIds: readonly string[],
  shownPending: ReadonlySet<string> = new Set(),
) {
  const wanted = new Set(playerIds);
  const playerRows = await tx.excludedRound.findMany({
    where: { roundId, requestedBy: "PLAYER" },
    select: { id: true, playerId: true, status: true },
  });
  const approve = playerRows.filter((r) => wanted.has(r.playerId) && !takesEffect(r.status)).map((r) => r.id);
  const reject = playerRows
    .filter(
      (r) =>
        !wanted.has(r.playerId) &&
        (takesEffect(r.status) || (r.status === "PENDING" && shownPending.has(r.playerId))),
    )
    .map((r) => r.id);
  if (approve.length > 0) {
    await tx.excludedRound.updateMany({ where: { id: { in: approve } }, data: { status: "APPROVED" } });
  }
  if (reject.length > 0) {
    await tx.excludedRound.updateMany({ where: { id: { in: reject } }, data: { status: "REJECTED" } });
  }
  // The arbiter's (and system) rows: replaced by the list.
  await tx.excludedRound.deleteMany({
    where: { roundId, requestedBy: { not: "PLAYER" } },
  });
  const requestedByPlayer = new Set(playerRows.map((r) => r.playerId));
  const created = playerIds.filter((playerId) => !requestedByPlayer.has(playerId));
  if (created.length > 0) {
    await tx.excludedRound.createMany({
      data: created.map((playerId) => ({ playerId, roundId })),
    });
  }
}

async function findRound(tournamentId: string, roundNumber: number) {
  return db.round.findUnique({
    where: {
      tournamentId_roundNumber: { tournamentId, roundNumber },
    },
  });
}

export const GET = route<Params>(
  "GET /api/tournaments/[id]/rounds/[roundNumber]/exclusions",
  { ns: "common" },
  async (_request, { id, roundNumber: roundNumberStr }) => {
    const tApi = await getTranslations("tournamentApi");
    authed(await requireTournamentReadAccess(id));
    const roundNumber = parseRoundNumber(roundNumberStr);

    const round = await findRound(id, roundNumber);
    if (!round) {
      return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    }

    const exclusions = await db.excludedRound.findMany({
      where: { roundId: round.id },
      select: { playerId: true, status: true },
    });

    // `playerIds`: the players the next pairing leaves out (what the
    // generation reads: AUTO / APPROVED). `pendingPlayerIds`: players' own
    // bye requests still awaiting the arbiter (they pair nobody out until
    // approved; a save that lists the player approves the request).
    return NextResponse.json({
      playerIds: exclusions.filter((e) => takesEffect(e.status)).map((e) => e.playerId),
      pendingPlayerIds: exclusions.filter((e) => e.status === "PENDING").map((e) => e.playerId),
    });
  },
);

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/rounds/[roundNumber]/exclusions",
  { ns: "common" },
  async (request, { id, roundNumber: roundNumberStr }) => {
    const tApi = await getTranslations("tournamentApi");
    authed(await requireTournamentAccess(id));
    const roundNumber = parseRoundNumber(roundNumberStr);

    const round = await findRound(id, roundNumber);
    if (!round) {
      return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    }

    const parsed = await parseBody(request, exclusionPutSchema, {
      ns: "common",
      key: "validationFailed",
    });
    // One row per player (`@@unique([playerId, roundId])`): a player sent
    // twice (double click, an API client) is excluded once, not a P2002 500.
    const playerIds = [...new Set(parsed.playerIds)];

    // Validate all player IDs belong to this tournament
    if (playerIds.length > 0) {
      const players = await db.player.findMany({
        where: { id: { in: playerIds }, tournamentId: id },
        select: { id: true },
      });
      const validIds = new Set(players.map((p) => p.id));
      for (const pid of playerIds) {
        if (!validIds.has(pid)) {
          return NextResponse.json(
            { error: tApi("playerNotInTournament", { playerId: pid }) },
            { status: 400 }
          );
        }
      }
    }

    // Exclusions are read only when a Swiss round is paired (and by
    // regenerate of a round robin in manual mode): anywhere else they would
    // be stored without effect — the explained EXCLUSIONS_NOT_SWISS block
    // (class ii, docs/plans/arbiter-flexibility.md, Phase 4).
    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { id: true, type: true, status: true, rounds: true, rrMode: true },
    });
    if (!tournament) {
      return NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 });
    }
    if (!exclusionsTakeEffect(await roundSystem(tournament, round), tournament.rrMode)) {
      blocked(
        { code: "EXCLUSIONS_NOT_SWISS", error: { ns: "blocks", key: "reason.EXCLUSIONS_NOT_SWISS" } },
        id,
      );
    }

    await db.$transaction(async (tx) => {
      // Round lock first (global lock order, src/lib/rounds/lock.ts): the
      // exclusions are rows under the round. A round deleted meanwhile: the
      // pre-check's 404.
      const lockedStatus = await lockRound(tx, round.id);
      if (lockedStatus === null) {
        exit(NextResponse.json({ error: tApi("roundNotFound") }, { status: 404 }));
      }
      // A round with results is paired already: its exclusions are never
      // read again (EXCLUSIONS_ROUND_STARTED, class ii). Decided on the
      // status as locked; the throw rolls the transaction back.
      if (exclusionsRoundStarted(lockedStatus)) {
        blocked(
          {
            code: "EXCLUSIONS_ROUND_STARTED",
            error: { ns: "blocks", key: "reason.EXCLUSIONS_ROUND_STARTED", params: { round: roundNumber } },
            params: { round: roundNumber },
          },
          id,
        );
      }
      await saveExclusions(tx, round.id, playerIds, new Set(parsed.pendingPlayerIds ?? []));
    }, ROUND_WRITE_TX);

    return NextResponse.json({ playerIds });
  },
);
