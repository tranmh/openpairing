import { NextResponse } from "next/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTeamOfficialAccess } from "@/lib/auth-helpers";
import { userActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { leagueNotFound } from "@/lib/league/match-facts-route";
import { actOnPostponementTx, officialPostponementJson, requireOfficialPostponementDivision } from "@/lib/league/postponement-route";
import { fireMatchRescheduled } from "@/lib/push/change";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { postponementActionSchema } from "@/lib/validations/match-facts";
import { sendPostponementMails } from "@/lib/league/postponement-mail";
import { getLocale } from "next-intl/server";

type Params = { teamId: string; matchId: string; requestId: string };

/**
 * A captain / deputy answers a postponement request of a match of the team
 * (Phase 5): `consent` / `decline` (the side that did not ask), `withdraw`
 * (the asking side). Approving and refusing are the director's (409
 * POSTPONEMENT_NOT_PARTY); a team official accepts no block. League mode
 * only (review m10); no user ids in the answer (review m11).
 */
export const PATCH = route<Params>(
  "PATCH /api/league/teams/[teamId]/matches/[matchId]/postponements/[requestId]",
  { ns: "common" },
  async (request, { teamId, matchId, requestId }) => {
    const { session, team, user } = authed(await requireTeamOfficialAccess(teamId));
    const division = await requireOfficialPostponementDivision(team.tournamentId);
    const found = await db.postponementRequest.findFirst({
      where: { id: requestId, tournamentId: division.id, teamPairingId: matchId },
      select: { teamPairingId: true, teamPairing: { select: { roundId: true } } },
    });
    if (!found) return leagueNotFound("postponementNotFound");
    const body = await parseBody(request, postponementActionSchema, { ns: "common", key: "validationFailed" });
    const result = await db.$transaction(
      (tx) =>
        actOnPostponementTx(tx, {
          division,
          requestId,
          matchId: found.teamPairingId,
          roundId: found.teamPairing.roundId,
          action: body.action,
          note: body.note || null,
          acks: new Set<string>(),
          actor: { kind: "teamOfficial", teamId },
          userId: user.id,
          auditActor: userActor(session),
          now: new Date(),
        }),
      ROUND_WRITE_TX,
    );
    if (result.moved) fireMatchRescheduled(found.teamPairing.roundId, result.moved.sides, result.moved.at);
    // League WTO port, phase 7: the mail of the step (none for a withdrawal).
    if (division.inLeague && result.mail.event) {
      void sendPostponementMails({ tournamentId: division.id, matchId: found.teamPairingId, requestId, ...result.mail, event: result.mail.event, locale: await getLocale() });
    }
    return NextResponse.json(officialPostponementJson(result.json));
  },
);
