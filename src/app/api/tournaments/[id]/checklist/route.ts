import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { ENCOUNTER_SELECT, encounterConfigOf, isSwissRound } from "@/lib/encounter/config";
import { rowPoints } from "@/lib/tiebreak/round-points";
import { getPlayerRating } from "@/lib/pairing/converter";
import { buildChecklist } from "@/lib/checklist/build-checklist";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/checklist",
  { ns: "common" },
  async (_request, { id }) => {
    const tE = await getTranslations("apiError");
    authed(await requireTournamentReadAccess(id));

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { id: true, sortingDisplay: true, type: true, ...ENCOUNTER_SELECT },
    });
    if (!tournament) {
      return NextResponse.json(
        { error: tE("tournamentNotFound") },
        { status: 404 },
      );
    }

    // Load all rounds with pairings and player names
    const rounds = await db.round.findMany({
      where: { tournamentId: id },
      orderBy: { roundNumber: "asc" },
      select: {
        roundNumber: true,
        pairingSystem: true,
        pairings: {
          select: {
            whitePlayerId: true,
            blackPlayerId: true,
            result: true,
            encounterResults: true,
            whitePlayer: { select: { id: true, name: true } },
            blackPlayer: { select: { id: true, name: true } },
          },
        },
      },
    });

    // Load active players
    const players = await db.player.findMany({
      where: { tournamentId: id, active: true },
      select: {
        id: true,
        name: true,
        startingRank: true,
        ratingNational: true,
        ratingInternational: true,
      },
    });

    const checklistPlayers = players.map((p) => ({
      id: p.id,
      name: p.name,
      startingRank: p.startingRank,
      rating: getPlayerRating(
        p.ratingNational,
        p.ratingInternational,
        tournament.sortingDisplay,
      ),
    }));

    const encounter = encounterConfigOf(tournament);
    const swissRounds = new Set(rounds.filter((r) => isSwissRound(r, tournament.type)).map((r) => r.roundNumber));
    const entries = encounter
      ? buildChecklist(checklistPlayers, rounds, (round, pairing, isWhite) =>
          rowPoints({ encounter }, { encounter: swissRounds.has(round.roundNumber) }, pairing, isWhite),
        )
      : buildChecklist(checklistPlayers, rounds);

    return NextResponse.json({
      entries,
      totalRounds: rounds.length,
    });
  },
);
