/**
 * Shared loader for the public-tournament chrome props. Pages call this so
 * the hero band, status pill and tabs stay consistent across tabs without
 * re-implementing the breadcrumb / owner-check logic five times.
 */
import { loadStageLinks, publicStagePath } from "@/lib/follow-up/links";
import { db } from "@/lib/db";
import { hasPublishedGames } from "@/lib/score-sheets/store";
import { auth } from "@/lib/auth";
import { loadLiveTournamentIds } from "@/lib/public/load-live";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { getTournamentAccess } from "@/lib/tournament-access";
import { loadEventSiblings } from "@/lib/event/siblings";
import { loadPublicRoundsPlayed } from "@/lib/league/held-results";
import { inLeagueSeason } from "@/lib/league/season-fact";

export async function loadChromeData(slugOrId: string) {
  const tournament = await resolvePublicTournament(slugOrId);
  // One tournament in several stages: the name above is the tournament's, the address the stage's own.
  const stages = await loadStageLinks(tournament.id);
  const stage = stages.find((s) => s.id === tournament.id);
  const basePath = stage ? publicStagePath(stage) : `/public/tournaments/${tournament.publicSlug ?? tournament.id}`;

  const session = await auth();
  // Owner, admins AND writing collaborators get the edit button — the old
  // owner/admin-only check hid it from FULL collaborators. READ_ONLY
  // (foreign arbiters) stays without it: the pill says "Bearbeiten".
  const access = session?.user?.id
    ? await getTournamentAccess(tournament.id)
    : null;
  const editHref =
    access && !access.readOnly ? `/tournaments/${tournament.id}` : undefined;

  // Public scope: DRAFT siblings are dropped — they 404 on every public URL.
  const event = tournament.eventId
    ? await loadEventSiblings(tournament.eventId, "public")
    : null;

  const playerCount = await db.player.count({
    where: { tournamentId: tournament.id, active: true },
  });

  // currentRound: the first paired round still being played (a round robin
  // pairs all its rounds at once), falling back to the most recent COMPLETED.
  const paired = await db.round.findFirst({
    where: { tournamentId: tournament.id, status: { in: ["PAIRED", "IN_PROGRESS"] } },
    orderBy: { roundNumber: "asc" },
    select: { roundNumber: true },
  });
  const completed = await db.round.findFirst({
    where: { tournamentId: tournament.id, status: "COMPLETED" },
    orderBy: { roundNumber: "desc" },
    select: { roundNumber: true },
  });
  const currentRound = paired?.roundNumber ?? completed?.roundNumber;
  // Number of rounds whose results are final. Used for the unambiguous
  // "rounds played" meta field — distinct from the active round a spectator
  // may be viewing on the pairings tab. A league division that holds captain
  // results back before approval (team leagues, Phase 6 item 7) does not
  // count a completed round whose every match is held, as its public table
  // does not; the flag comes with the tournament row (no query), so every
  // other tournament counts as before.
  const roundsPlayed =
    tournament.leagueReleaseResults === false
      ? await loadPublicRoundsPlayed(tournament.id)
      : await db.round.count({
          where: { tournamentId: tournament.id, status: "COMPLETED" },
        });

  // Drives the Games tab — shown once any broadcast game or a confirmed score sheet exists.
  const hasBroadcastGames =
    (await db.broadcastGame.count({
      where: { round: { tournamentId: tournament.id } },
    })) > 0 || (await hasPublishedGames(tournament.id));

  const live =
    tournament.status === "IN_PROGRESS" && (await loadLiveTournamentIds([tournament.id])).has(tournament.id);

  return {
    tournament: { ...tournament, ...(stage ? { name: stages[0].name } : {}), live },
    /** A further stage: the page of the first one. */
    firstStagePath: stage && stage.depth > 0 ? publicStagePath(stages[0]) : null,
    basePath,
    editHref,
    playerCount,
    currentRound,
    roundsPlayed,
    hasBroadcastGames,
    event: event
      ? {
          name: event.name,
          slug: event.publicSlug ?? event.id,
          // Team leagues (Phase 6): a season's team tournaments are divisions.
          // On the offline binary (an event checkout: a plain local event) the division's own fact (review m1).
          ...(inLeagueSeason({ event, remoteLeagueSeason: tournament.remoteLeagueSeason }) ? { leagueSeason: true } : {}),
          siblings: event.tournaments,
          currentTournamentId: stages[0]?.id ?? tournament.id,
        }
      : null,
  };
}
