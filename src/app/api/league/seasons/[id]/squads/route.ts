import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { parseBody, route } from "@/lib/api/route";
import { ackSearchParams, parseAcknowledgements, pickBlockToAnswer } from "@/lib/blocks/acks";
import { birthDateOf, dayToDate, lockClubSquad, samePersonOnList, seasonClubIds } from "@/lib/league/squad-apply";
import { clubSideStatus, judgeSquadWrite, loadSquadRuleContext, nextReserveRank } from "@/lib/league/squad-checks";
import { requireSquadSeason, seasonSquadsJson, squadAccessForClub, squadAccessPrecheck, squadBlocked, squadTeamsLabel } from "@/lib/league/squad-route";
import { lineupRefusal } from "@/lib/league/lineup-route";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { squadEntryCreateSchema } from "@/lib/validations/lineup";

type Params = { id: string };

/** The id the new entry is judged under before it exists. */
const NEW_ENTRY = "(new)";

/**
 * A league season's squad lists (docs/plans/team-leagues.md, Phase 4): the
 * season's squad settings, its clubs with their teams per division, and the
 * entries (`?clubId=` one club) with their appearances this season. The
 * season's owner or the admin tier (`requireEventAccess`), or an admin of
 * the club `?clubId=` names (Phase 5: its own list only).
 */
export const GET = route<Params>("GET /api/league/seasons/[id]/squads", { ns: "common" }, async (request, { id }) => {
  const clubId = new URL(request.url).searchParams.get("clubId") ?? undefined;
  await squadAccessForClub(await squadAccessPrecheck(id), id, clubId);
  const season = await requireSquadSeason(id);
  const body = await db.$transaction((tx) => seasonSquadsJson(tx, season, clubId));
  return NextResponse.json(body);
});

/**
 * Add an entry to a club's list: after its last entry, or at `rank` (the
 * entries from there move down; § 12 (2) Satz 5: a late entry may go
 * anywhere in the order). The club fields a team in the season (400
 * `squadClubNotInSeason`). Regular of `teamNumber`, reserve of
 * `reserveTeamNumber` at `reserveRank` (default: after the team's reserves);
 * the same team twice is 400 `squadReserveSameTeam`. Explained blocks
 * (`judgeSquadWrite`): SQUAD_AFTER_DEADLINE before round 1 of the team's
 * division, SQUAD_WINDOW_CLOSED from round 1 (a club admin: plain 409
 * `squadWindowClosed`), and the team-list rules of the SVW WTO
 * (SQUAD_LIST_TOO_LONG, SQUAD_TOO_MANY_TEAMS, SQUAD_RESERVE_NOT_HIGHER,
 * SQUAD_TOO_MANY_GUESTS, SQUAD_TOP_BOARDS_RATING). An entry after the
 * deadline or the division's start is a late entry. `approve: true` approves
 * it at once (the director, stamped); otherwise it is PENDING — a club
 * admin's after round 1 too, unless the division waives the approval
 * (`lateApproval` false). An admin of the club (Phase 5) accepts no block
 * (`squadBlocked`).
 */
export const POST = route<Params>("POST /api/league/seasons/[id]/squads", { ns: "common" }, async (request, { id }) => {
  const pre = await squadAccessPrecheck(id);
  const season = await requireSquadSeason(id);
  const body = await parseBody(request, squadEntryCreateSchema, { ns: "common", key: "validationFailed" });
  const access = await squadAccessForClub(pre, id, body.leagueClubId);
  const { session } = access;
  const director = access.via === "director";
  const acks = director ? parseAcknowledgements({ searchParams: ackSearchParams(request), body }) : new Set<string>();
  if (!(await seasonClubIds(db, id)).has(body.leagueClubId)) return lineupRefusal("squadClubNotInSeason");
  const teamNumber = body.teamNumber ?? null;
  const reserveTeamNumber = body.reserveTeamNumber ?? null;
  if (teamNumber !== null && teamNumber === reserveTeamNumber) return lineupRefusal("squadReserveSameTeam");
  const now = new Date();

  const created = await db.$transaction(async (tx) => {
    const list = await lockClubSquad(tx, id, body.leagueClubId);
    const ctx = await loadSquadRuleContext(tx, id);
    const person = {
      name: body.name,
      birthDate: birthDateOf(body.birthDate) ?? null,
      fideId: body.fideId ?? null,
      nationalId: body.nationalId ?? null,
      pkz: body.pkz ?? null,
      dwzIndex: body.dwzIndex ?? null,
      email: body.email ?? null,
    };
    // One person, one place on a club's list (review finding m10).
    const twice = samePersonOnList(person, ctx.entries.filter((o) => o.leagueClubId === body.leagueClubId));
    if (twice) return lineupRefusal("squadPersonOnList", { name: body.name, other: twice.name });

    const rank = Math.min(body.rank ?? list.length + 1, list.length + 1);
    const reserveRank =
      reserveTeamNumber === null ? null : (body.reserveRank ?? nextReserveRank(ctx.entries, { leagueClubId: body.leagueClubId, number: reserveTeamNumber }));
    const draft = {
      id: NEW_ENTRY,
      leagueClubId: body.leagueClubId,
      rank,
      ...person,
      teamNumber,
      reserveTeamNumber,
      reserveRank,
      isGuest: body.isGuest ?? false,
      status: (body.approve && director ? "APPROVED" : "PENDING") as "APPROVED" | "PENDING",
      ratingNational: body.ratingNational ?? 0,
      ratingInternational: body.ratingInternational ?? 0,
    };
    const after = [...ctx.entries.map((e) => (e.leagueClubId === body.leagueClubId && e.rank >= rank ? { ...e, rank: e.rank + 1 } : e)), draft];
    const judged = await judgeSquadWrite(tx, ctx, {
      eventId: id,
      via: access.via,
      after,
      written: [NEW_ENTRY],
      clubId: body.leagueClubId,
      season,
      now,
      name: body.name,
      timing: true,
      label: await squadTeamsLabel(access, ctx),
    });
    if (judged.refusal) return lineupRefusal(judged.refusal.key, judged.refusal.params, 409);
    const answer = pickBlockToAnswer(judged.blocks, acks);
    if (answer) await squadBlocked(access, answer, id);

    // Make room: the entries from `rank` move down (written from the bottom).
    for (const row of [...list].reverse()) {
      if (row.rank >= rank) await tx.squadEntry.update({ where: { id: row.id }, data: { rank: row.rank + 1 } });
    }
    const status = body.approve && director ? "APPROVED" : director ? "PENDING" : clubSideStatus(judged.timing);
    return tx.squadEntry.create({
      data: {
        eventId: id,
        leagueClubId: body.leagueClubId,
        rank,
        ...person,
        title: body.title ?? null,
        federation: body.federation ?? null,
        sex: body.sex ?? null,
        ratingNational: draft.ratingNational,
        ratingInternational: draft.ratingInternational,
        teamNumber,
        reserveTeamNumber,
        reserveRank,
        isGuest: draft.isGuest,
        validFrom: dayToDate(body.validFrom) ?? null,
        validUntil: dayToDate(body.validUntil) ?? null,
        lateEntry: judged.timing.started || judged.timing.deadline !== null,
        status,
        ...(status === "APPROVED" ? { approvedAt: now, approvedById: director ? (session.user?.id ?? null) : null } : {}),
      },
      select: { id: true },
    });
  }, TOURNAMENT_WRITE_TX);
  return NextResponse.json({ id: created.id }, { status: 201 });
});
