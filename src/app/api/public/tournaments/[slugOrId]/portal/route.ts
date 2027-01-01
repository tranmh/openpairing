import { loadOwnFees } from "@/lib/fees/load";
import { NextResponse } from "next/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { getPortalEmail } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import { isEncounterRound } from "@/lib/encounter/player-results";
import { getTranslations } from "next-intl/server";
import { loadPlayerDwzHistory } from "@/lib/dwz/loader";
import { route } from "@/lib/api/route";
import { completedMailRecipientsWhere } from "@/lib/notify/tournament-completed";
import { emailEquals } from "@/lib/email/address";
import { portalIdentity } from "@/lib/access-slips/portal-identity";

type Params = { slugOrId: string };

export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/portal",
  { ns: "common" },
  async (_request, { slugOrId }) => {
    const t = await getTranslations("apiError");

    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json(
        { error: t("tournamentNotFound") },
        { status: 404 }
      );
    }

    const email = await getPortalEmail(tournament.id);
    // Phase 4 D: an access slip's session speaks for its one player only —
    // no registrations, no reports, no e-mail.
    const identity = await portalIdentity(tournament.id, email);
    if (!identity) {
      return NextResponse.json(
        { error: t("notAuthenticated") },
        { status: 401 }
      );
    }

    const registrations = email
      ? await db.registration.findMany({
          where: { email: emailEquals(email), tournamentId: tournament.id },
          omit: { manageTokenHash: true, promotionTokenHash: true },
          orderBy: { createdAt: "desc" },
        })
      : [];

    // Personal reports of a finished tournament (the completion mail points
    // here): the email's players the mail goes to, a withdrawn player who
    // played included. The report route authorizes them by this cookie.
    const slug = tournament.publicSlug || tournament.id;
    const reportPlayers =
      tournament.status === "COMPLETED" && email
        ? await db.player.findMany({
            where: { ...completedMailRecipientsWhere(tournament.id), email: emailEquals(email) },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
          })
        : [];
    const players = await db.player.findMany({
      // Player.email is stored as typed ("Anna@X.com"), the cookie lower-cased.
      // In a finished tournament a withdrawn player who played (a report
      // player) sees their own row too, not the "no players" empty state.
      where: identity.kind === "slip" ? { id: identity.playerId, tournamentId: tournament.id, active: true } : {
        email: emailEquals(identity.email),
        tournamentId: tournament.id,
        ...(reportPlayers.length > 0
          ? { OR: [{ active: true }, { id: { in: reportPlayers.map((p) => p.id) } }] }
          : { active: true }),
      },
      select: {
        id: true,
        name: true,
        startingRank: true,
        ratingNational: true,
        ratingInternational: true,
        federation: true,
        club: true,
        title: true,
        active: true,
        checkIn: true,
        entryFeeStatus: true,
        acceptedRulesVersion: true,
        firstPortalVisitAt: true,
        withdrawnAt: true,
      },
    });

    const playerIds = players.map((p) => p.id);
    const fees = await loadOwnFees(playerIds, tournament);

    const currentRound = await db.round.findFirst({
      where: {
        tournamentId: tournament.id,
        status: { in: ["PAIRED", "IN_PROGRESS"] },
      },
      orderBy: { roundNumber: "desc" },
    });

    let pairings: Awaited<ReturnType<typeof db.pairing.findMany>> = [];
    if (currentRound && playerIds.length > 0) {
      pairings = await db.pairing.findMany({
        where: {
          roundId: currentRound.id,
          OR: [
            { whitePlayerId: { in: playerIds } },
            { blackPlayerId: { in: playerIds } },
          ],
        },
        include: {
          whitePlayer: { select: { id: true, name: true } },
          blackPlayer: { select: { id: true, name: true } },
          resultSubmissions: {
            select: {
              id: true,
              claimedResult: true,
              status: true,
              submittedForPlayerId: true,
            },
          },
        },
      });
    }

    // Schedule
    const schedule = await db.roundSchedule.findMany({
      where: { tournamentId: tournament.id },
      orderBy: { roundNumber: "asc" },
    });

    // Prizes
    const prizes = await db.prizeConfig.findMany({
      where: { tournamentId: tournament.id },
      orderBy: { place: "asc" },
    });
    // Category prizes (D6.3): the categories that award one, in their order.
    const categoryPrizes = (
      await db.categoryConfig.findMany({
        where: { tournamentId: tournament.id },
        orderBy: [{ type: "asc" }, { priority: "asc" }],
        select: { name: true, prizeAmounts: true },
      })
    )
      .filter((c) => (c.prizeAmounts ?? []).length > 0)
      .map((c) => ({ name: c.name, amounts: c.prizeAmounts }));

    // All rounds + this player's bye requests (for portal-byes UI).
    // Normal generation creates Round rows lazily (only when paired), so
    // future rounds have no row yet — pad out to the announced round count
    // with synthetic { id: null, status: "FUTURE" } entries so players can
    // request byes for upcoming rounds. Joins RoundSchedule to surface
    // scheduledFor for the cutoff check.
    const rawRounds = await db.round.findMany({
      where: { tournamentId: tournament.id },
      select: { id: true, roundNumber: true, status: true },
      orderBy: { roundNumber: "asc" },
    });
    const schedulesByRound = new Map(schedule.map((s) => [s.roundNumber, s.dateTime]));
    const roundsByNumber = new Map(rawRounds.map((r) => [r.roundNumber, r]));
    const roundNumbers = new Set<number>();
    for (let n = 1; n <= tournament.rounds; n++) roundNumbers.add(n);
    for (const r of rawRounds) roundNumbers.add(r.roundNumber);
    const rounds = [...roundNumbers]
      .sort((a, b) => a - b)
      .map((n) => {
        const existing = roundsByNumber.get(n);
        return {
          id: existing?.id ?? null,
          roundNumber: n,
          status: existing?.status ?? "FUTURE",
          scheduledFor: schedulesByRound.get(n)?.toISOString() ?? null,
        };
      });
    const excludedRounds = playerIds.length > 0
      ? await db.excludedRound.findMany({
          where: { playerId: { in: playerIds } },
          select: { roundId: true, status: true, playerId: true },
        })
      : [];

    // Unread highlights for this player
    const highlights = playerIds.length > 0
      ? await db.highlight.findMany({
          where: { playerId: { in: playerIds }, dismissedAt: null, revokedAt: null },
          orderBy: { createdAt: "desc" },
          take: 50,
        })
      : [];

    // DWZ history per player (in parallel, only when ratingNational > 0)
    const dwzMap = new Map<string, Awaited<ReturnType<typeof loadPlayerDwzHistory>>>();
    await Promise.all(
      players
        .filter((p) => p.ratingNational > 0)
        .map(async (p) => {
          // The player's own portal is no dashboard: an anonymous visitor
          // with the portal link opens it, so it gets the public view — a
          // captain result awaiting approval in a division that does not
          // release results is held back (team leagues, Phase 6 item 7).
          const dwz = await loadPlayerDwzHistory(tournament.id, p.id, { publicView: true });
          if (dwz) dwzMap.set(p.id, dwz);
        })
    );

    return NextResponse.json({
      tournament: {
        id: tournament.id,
        name: tournament.name,
        type: tournament.type,
        registrationOpen: tournament.registrationOpen,
        registrationDeadline: tournament.registrationDeadline,
        checkInEnabled: tournament.checkInEnabled,
        resultEntryMode: tournament.resultEntryMode,
        // Online play: the game produces the result, the portal offers no submission.
        onlinePlay: tournament.onlinePlay,
        status: tournament.status,
        rounds: tournament.rounds,
        rulesText: tournament.rulesText,
        rulesUrl: tournament.rulesUrl,
        rulesVersion: tournament.rulesVersion,
        privacyVersion: tournament.privacyVersion,
        entryFeeAmount: tournament.entryFeeAmount ? Number(tournament.entryFeeAmount) : null,
        prizeCurrency: tournament.prizeCurrency,
      },
      email: email ?? null,
      access: identity.kind,
      registrations,
      players: players.map((p) => ({
        ...p,
        fee: fees.get(p.id)?.fee ?? null,
        // A slip speaks for one player at the board, not for their money.
        receipts: identity.kind === "slip" ? [] : (fees.get(p.id)?.receipts ?? []),
      })),
      currentRound: currentRound
        ? { id: currentRound.id, roundNumber: currentRound.roundNumber, status: currentRound.status,
            // Several games per pairing: entered by the arbiter only.
            ...((await isEncounterRound(db, tournament, currentRound)) ? { encounters: true } : {}) }
        : null,
      pairings,
      schedule: schedule.map((s) => ({
        roundNumber: s.roundNumber,
        dateTime: s.dateTime.toISOString(),
      })),
      prizes,
      categoryPrizes,
      rounds,
      excludedRounds,
      highlights: highlights.map((h) => ({
        id: h.id,
        playerId: h.playerId,
        type: h.type,
        payload: h.payload,
        createdAt: h.createdAt.toISOString(),
      })),
      byeRequestCutoffHours: tournament.byeRequestCutoffHours,
      reports: reportPlayers.map((p) => ({
        playerId: p.id,
        name: p.name,
        href: `/api/public/tournaments/${slug}/players/${p.id}/report.pdf`,
      })),
      dwz: Object.fromEntries(
        Array.from(dwzMap.entries()).map(([playerId, history]) => {
          if (!history) return [playerId, null];
          // Find the latest history row that has a snapshot
          const latest = [...history.history].reverse().find((r) => r.snapshot !== null);
          if (!latest || !latest.snapshot) return [playerId, null];
          return [
            playerId,
            {
              ratingOld: history.player.ratingOld,
              ratingNew: latest.snapshot.ratingNew,
              delta: latest.snapshot.delta,
              isProvisional: latest.snapshot.insufficient || latest.snapshot.gamesCounted < 5 || latest.snapshot.isFirstDwz === true,
              roundsRemaining: Math.max(0, tournament.rounds - history.history.length),
            },
          ];
        })
      ),
    });
  },
);
