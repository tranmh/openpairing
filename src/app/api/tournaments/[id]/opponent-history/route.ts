import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import {
  buildOpponentHistory,
  serializeOpponentHistory,
} from "@/lib/pairing/rematch-check";
import { opponentHistoryQuerySchema as querySchema } from "@/lib/validations/standings-query";
import { authed, route, validate } from "@/lib/api/route";

type Params = { id: string };

/**
 * Color-agnostic "who has already played whom" map for a tournament, used by
 * the manual pairing editor to warn (non-blockingly) about rematches. Built
 * from every prior round that carries pairing data; byes contribute nothing.
 *
 * Read-only: foreign arbiters viewing another arbiter's tournament may fetch
 * this, so it uses requireTournamentReadAccess rather than the mutation guard.
 *
 * `?excludeRound=<n>` drops round n from the history query. The caller passes
 * the round currently being generated/edited: `findRematches` in
 * rematch-check.ts is deliberately color-agnostic (A-vs-B and B-vs-A both
 * count as "met"), so without this a pairing being edited in round n — e.g. a
 * plain color swap — would match its own pre-edit row from round n and
 * surface a false "already played in Rn" warning. Omitting the param is
 * byte-identical to the pre-fix behavior (no `not` clause).
 */
export const GET = route<Params>(
  "GET /api/tournaments/[id]/opponent-history",
  { ns: "common" },
  async (request, { id }) => {
    authed(await requireTournamentReadAccess(id));

    const url = new URL(request.url);
    const rawExcludeRound = url.searchParams.get("excludeRound");
    const { excludeRound } = validate(
      querySchema,
      { ...(rawExcludeRound !== null ? { excludeRound: rawExcludeRound } : {}) },
      { ns: "common", key: "validationFailed" },
    );

    const rounds = await db.round.findMany({
      where: {
        tournamentId: id,
        ...(excludeRound !== undefined
          ? { roundNumber: { not: excludeRound } }
          : {}),
      },
      orderBy: { roundNumber: "asc" },
      select: {
        roundNumber: true,
        pairings: {
          select: { whitePlayerId: true, blackPlayerId: true },
        },
      },
    });

    const history = buildOpponentHistory(rounds);
    return NextResponse.json(serializeOpponentHistory(history));
  },
);
