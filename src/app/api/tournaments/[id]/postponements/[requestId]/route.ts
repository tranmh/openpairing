import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { userActor } from "@/lib/audit";
import { authed, parseBody, route } from "@/lib/api/route";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";
import { leagueNotFound, requireFactsDivision } from "@/lib/league/match-facts-route";
import type { PostponementActor } from "@/lib/league/postponement";
import { actOnPostponementTx } from "@/lib/league/postponement-route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { fireMatchRescheduled } from "@/lib/push/change";
import { postponementActionSchema } from "@/lib/validations/match-facts";
import { sendPostponementMails } from "@/lib/league/postponement-mail";
import { getLocale } from "next-intl/server";

type Params = { id: string; requestId: string };

/**
 * Act on a postponement request (docs/plans/team-leagues.md, Phase 3):
 * `consent` / `decline` (the opponent's answer, which the director may
 * record), `approve` / `refuse` (the director's decision), `withdraw`.
 * Approving moves the match to the proposed date (`postponedFrom` keeps the
 * first original date). Explained blocks of an approval the director accepts
 * with `acknowledge`: no consent (POSTPONEMENT_WITHOUT_CONSENT), the
 * division's rules (POSTPONEMENT_LATER_DATE, POSTPONEMENT_SHORT_NOTICE; in a league season
 * SVW WTO § 14 (6): POSTPONEMENT_LAST_ROUND, POSTPONEMENT_PAST_NEXT_ROUND). A
 * match decided meanwhile cannot be moved (class ii). Under the match's round
 * lock; in the activity log as SCHEDULE_UPDATED (+ BLOCK_OVERRIDDEN).
 *
 * The actor is the director (`requireTournamentAccess`); a team official
 * acts through `PATCH /api/league/teams/[teamId]/matches/[matchId]/postponements/[requestId]`
 * (the same `actOnPostponementTx`, no block accepted).
 */
export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/postponements/[requestId]",
  { ns: "common" },
  async (request, { id, requestId }) => {
    const { session } = authed(await requireTournamentAccess(id));
    const division = await requireFactsDivision(id);
    const found = await db.postponementRequest.findFirst({
      where: { id: requestId, tournamentId: id },
      select: { teamPairingId: true, teamPairing: { select: { roundId: true } } },
    });
    if (!found) return leagueNotFound("postponementNotFound");
    const body = await parseBody(request, postponementActionSchema, { ns: "common", key: "validationFailed" });
    const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });
    const actor: PostponementActor = { kind: "director" };
    const now = new Date();

    const result = await db.$transaction(
      (tx) =>
        actOnPostponementTx(tx, {
          division,
          requestId,
          matchId: found.teamPairingId,
          roundId: found.teamPairing.roundId,
          action: body.action,
          note: body.note || null,
          acks,
          actor,
          userId: session.user.id ?? null,
          auditActor: userActor(session),
          now,
        }),
      ROUND_WRITE_TX,
    );
    // An approved postponement moved the match: its teams' followers hear of the new date.
    if (result.moved) fireMatchRescheduled(found.teamPairing.roundId, result.moved.sides, result.moved.at);
    // League WTO port, phase 7: the mail of the step (none for a withdrawal).
    if (division.inLeague && result.mail.event) {
      void sendPostponementMails({ tournamentId: id, matchId: found.teamPairingId, requestId, ...result.mail, event: result.mail.event, locale: await getLocale() });
    }
    return NextResponse.json(result.json);
  },
);
