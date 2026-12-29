import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { userActor } from "@/lib/audit";
import { authed, parseBody, route } from "@/lib/api/route";
import { findMatchRound } from "@/lib/league/match-facts-apply";
import { leagueNotFound, requireFactsDivision } from "@/lib/league/match-facts-route";
import type { PostponementActor } from "@/lib/league/postponement";
import { POSTPONEMENT_SELECT, postponementJson } from "@/lib/league/postponement-apply";
import { officialPostponementJson } from "@/lib/league/postponement-route";
import { requestPostponementTx } from "@/lib/league/postponement-route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { sendPostponementMails } from "@/lib/league/postponement-mail";
import { getLocale } from "next-intl/server";
import { postponementRequestSchema } from "@/lib/validations/match-facts";

type Params = { id: string; matchId: string };

/** The postponement requests of one match, newest first. */
export const GET = route<Params>(
  "GET /api/tournaments/[id]/team-matches/[matchId]/postponements",
  { ns: "common" },
  async (_request, { id, matchId }) => {
    const { access } = authed(await requireTournamentReadAccess(id));
    await requireFactsDivision(id);
    if (!(await findMatchRound(db, id, matchId))) return leagueNotFound("matchNotFound");
    const rows = await db.postponementRequest.findMany({
      where: { tournamentId: id, teamPairingId: matchId },
      orderBy: { createdAt: "desc" },
      select: POSTPONEMENT_SELECT,
    });
    // A foreign arbiter (READ_ONLY) gets names, no user ids (Phase 5 review M5 sweep).
    return NextResponse.json(rows.map((r) => (access === "READ_ONLY" ? officialPostponementJson(postponementJson(r)) : postponementJson(r))));
  },
);

/**
 * Ask to postpone a match to `proposedAt` (docs/plans/team-leagues.md,
 * Phase 3). The opponent consents or declines, the director approves or
 * refuses (PATCH `/postponements/[requestId]`). Refused (409, class ii): a
 * bye, a decided match, a second open request. The division's rules are not
 * decided here — the answer names them (`ruleBlocks`) and the approval asks
 * for their acceptance. Online only: the offline app sets the date directly.
 *
 * Who asks: the tournament's managers (`requireTournamentAccess`, the
 * director, `actor: director`); a team official asks through
 * `POST /api/league/teams/[teamId]/matches/[matchId]/postponements`
 * (`{ kind: "teamOfficial", teamId }`, the same `requestPostponementTx`).
 */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/team-matches/[matchId]/postponements",
  { ns: "common" },
  async (request, { id, matchId }) => {
    const { session } = authed(await requireTournamentAccess(id));
    const division = await requireFactsDivision(id);
    const located = await findMatchRound(db, id, matchId);
    if (!located) return leagueNotFound("matchNotFound");
    const body = await parseBody(request, postponementRequestSchema, { ns: "common", key: "validationFailed" });
    const actor: PostponementActor = { kind: "director" };
    const proposedAt = new Date(body.proposedAt);
    const now = new Date();

    const created = await db.$transaction(
      (tx) =>
        requestPostponementTx(tx, {
          division,
          matchId,
          roundId: located.roundId,
          actor,
          proposedAt,
          proposedAtText: body.proposedAt,
          reason: body.reason || null,
          userId: session.user.id ?? null,
          auditActor: userActor(session),
          now,
        }),
      ROUND_WRITE_TX,
    );
    // League WTO port, phase 7: the other side (here: both teams) and the directors hear of it.
    if (division.inLeague) void sendPostponementMails({ tournamentId: id, matchId, event: "requested", requestId: created.request.id, ...created.mail, locale: await getLocale() });
    const { mail: _mail, ...answer } = created;
    return NextResponse.json(answer, { status: 201 });
  },
);
