import { NextResponse } from "next/server";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { disputeListQuerySchema } from "@/lib/validations/dispute";
import { authed, route, validate } from "@/lib/api/route";

/**
 * GET /api/tournaments/[id]/disputes — list result disputes for a tournament
 * (MCP `list_disputes`), newest first, optional `?status=` filter.
 *
 * Guarded by requireTournamentAccess (OWNER/FULL/OPERATIONS), matching the
 * dashboard disputes page which bounces READ_ONLY foreign arbiters — disputes
 * carry player-submitted reasons and are an operations surface. Query and
 * includes mirror `src/app/(dashboard)/tournaments/[id]/disputes/page.tsx`:
 * ResultDispute has no tournamentId, so tenancy chains through
 * pairing.round (individual) or boardPairing.teamPairing.round (team).
 */
type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/disputes",
  { ns: "apiError" },
  async (request, { id }) => {
    authed(await requireTournamentAccess(id));

    const query = validate(
      disputeListQuerySchema,
      { status: new URL(request.url).searchParams.get("status") ?? undefined },
      { ns: "apiError", key: "validationFailed" },
    );

    const where: Prisma.ResultDisputeWhereInput = {
      OR: [
        { pairing: { round: { tournamentId: id } } },
        { boardPairing: { teamPairing: { round: { tournamentId: id } } } },
      ],
      ...(query.status ? { status: query.status } : {}),
    };

    const disputes = await db.resultDispute.findMany({
      where,
      include: {
        raisedBy: { select: { id: true, name: true } },
        resolvedBy: { select: { id: true, name: true } },
        pairing: {
          select: {
            id: true,
            boardNumber: true,
            result: true,
            round: { select: { roundNumber: true } },
            whitePlayer: { select: { id: true, name: true } },
            blackPlayer: { select: { id: true, name: true } },
          },
        },
        boardPairing: {
          select: {
            id: true,
            boardNumber: true,
            result: true,
            teamPairingId: true,
            teamPairing: { select: { round: { select: { roundNumber: true } } } },
            whitePlayer: { select: { id: true, name: true } },
            blackPlayer: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // Team leagues (Phase 5 review m24): a dispute a team official raised has
    // no player (`raisedBy` null) — it names the official and the team of the
    // side instead. Read only when such a dispute is listed (no query for any
    // other tournament).
    const officialDisputes = disputes.filter((d) => d.raisedByUserId != null);
    const officialNames = new Map<string, string>();
    const sideTeams = new Map<string, { HOME: string; AWAY: string | null }>();
    if (officialDisputes.length > 0) {
      const users = await db.user.findMany({
        where: { id: { in: [...new Set(officialDisputes.map((d) => d.raisedByUserId!))] } },
        select: { id: true, name: true },
      });
      for (const u of users) officialNames.set(u.id, u.name ?? "");
      const matchIds = [...new Set(officialDisputes.map((d) => d.boardPairing?.teamPairingId).filter((x): x is string => !!x))];
      const matches = await db.teamPairing.findMany({
        where: { id: { in: matchIds } },
        orderBy: TEAM_MATCH_ORDER,
        select: { id: true, homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } } },
      });
      for (const m of matches) sideTeams.set(m.id, { HOME: m.homeTeam.name, AWAY: m.awayTeam?.name ?? null });
    }

    return NextResponse.json({
      disputes: disputes.map((d) => {
        const game = d.pairing ?? d.boardPairing;
        return {
          id: d.id,
          status: d.status,
          claimedResult: d.claimedResult,
          reason: d.reason,
          resolution: d.resolution,
          createdAt: d.createdAt,
          resolvedAt: d.resolvedAt,
          raisedBy: d.raisedBy,
          // Only on an official's dispute: the shape of every other dispute is unchanged.
          ...(d.raisedByUserId != null
            ? {
                raisedByOfficial: {
                  name: officialNames.get(d.raisedByUserId) ?? null,
                  side: d.raisedBySide,
                  team: d.raisedBySide && d.boardPairing ? (sideTeams.get(d.boardPairing.teamPairingId)?.[d.raisedBySide] ?? null) : null,
                },
              }
            : {}),
          resolvedBy: d.resolvedBy,
          pairingId: d.pairingId,
          boardPairingId: d.boardPairingId,
          teamPairingId: d.boardPairing?.teamPairingId ?? null,
          roundNumber:
            d.pairing?.round.roundNumber ??
            d.boardPairing?.teamPairing.round.roundNumber ??
            null,
          boardNumber: game?.boardNumber ?? null,
          currentResult: game?.result ?? null,
          white: game?.whitePlayer ?? null,
          black: game?.blackPlayer ?? null,
        };
      }),
    });
  },
);
