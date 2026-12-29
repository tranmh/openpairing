import { NextResponse } from "next/server";
import { getLocale } from "next-intl/server";
import { db } from "@/lib/db";
import { blocked, parseBody, route } from "@/lib/api/route";
import { ackSearchParams, parseAcknowledgements, pickBlockToAnswer } from "@/lib/blocks/acks";
import { lineupRefusal } from "@/lib/league/lineup-route";
import {
  birthDateOf,
  changedDecisionFields,
  clubAdminDecisionReset,
  dayToDate,
  entryFielded,
  entryFieldedBlock,
  lockClubSquad,
  samePersonOnList,
  writeRanks,
} from "@/lib/league/squad-apply";
import { judgeSquadWrite, loadSquadRuleContext, nextReserveRank } from "@/lib/league/squad-checks";
import { notifyLateEntryDecision } from "@/lib/league/league-mail";
import { requireSquadSeason, squadAccessForClub, squadAccessPrecheck, squadBlocked, squadTeamsLabel } from "@/lib/league/squad-route";
import { squadListEntryOf } from "@/lib/league/squad-store";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { squadEntryPatchSchema } from "@/lib/validations/lineup";

type Params = { id: string; entryId: string };

/**
 * Change a squad entry: person, teams (regular of `teamNumber`, reserve of
 * `reserveTeamNumber` at `reserveRank`), guest flag, validity, and the
 * director's decision (`status`: APPROVED stamps approvedAt / approvedBy,
 * PENDING / REJECTED clear them). Under the club's list lock, judged by
 * `judgeSquadWrite`: the team-list rules and § 12 (2) Satz 4 (no move within
 * or between teams once the division started) for everyone; the deadline /
 * change window when a list fact changes (the director's decision alone is
 * not a change of the list). An admin of the entry's club (Phase 5) changes
 * everything but the decision (`status`: 403 squadDecisionDirectorOnly) and
 * accepts no block; their change of a decision fact
 * (`SQUAD_DECISION_FIELDS`) puts an approved or rejected entry back to
 * PENDING (`clubAdminDecisionReset`). The decision on a late entry is mailed
 * after the commit (approved: the officials of the division's teams;
 * rejected: the club's admins — `notifyLateEntryDecision`).
 */
export const PATCH = route<Params>("PATCH /api/league/seasons/[id]/squads/[entryId]", { ns: "common" }, async (request, { id, entryId }) => {
  const pre = await squadAccessPrecheck(id);
  const season = await requireSquadSeason(id);
  const body = await parseBody(request, squadEntryPatchSchema, { ns: "common", key: "validationFailed" });
  const found = await db.squadEntry.findFirst({ where: { id: entryId, eventId: id }, select: { leagueClubId: true } });
  const access = await squadAccessForClub(pre, id, found?.leagueClubId);
  const { session } = access;
  const director = access.via === "director";
  if (!found) return lineupRefusal("squadEntryNotFound", {}, 404);
  if (!director && body.status !== undefined) return lineupRefusal("squadDecisionDirectorOnly", {}, 403);
  const acks = director ? parseAcknowledgements({ searchParams: ackSearchParams(request), body }) : new Set<string>();
  const now = new Date();

  const { updated, decided } = await db.$transaction(async (tx) => {
    await lockClubSquad(tx, id, found.leagueClubId);
    const row = await tx.squadEntry.findFirst({ where: { id: entryId, eventId: id } });
    if (!row) return lineupRefusal("squadEntryNotFound", {}, 404);
    const ctx = await loadSquadRuleContext(tx, id);
    const validFrom = body.validFrom !== undefined ? dayToDate(body.validFrom) : row.validFrom;
    const validUntil = body.validUntil !== undefined ? dayToDate(body.validUntil) : row.validUntil;
    if (validFrom && validUntil && validFrom.getTime() > validUntil.getTime()) return lineupRefusal("squadValidityRange");
    const person = {
      name: body.name ?? row.name,
      birthDate: body.birthDate !== undefined ? (birthDateOf(body.birthDate) ?? null) : row.birthDate,
      fideId: body.fideId !== undefined ? body.fideId : row.fideId,
      nationalId: body.nationalId !== undefined ? body.nationalId : row.nationalId,
      pkz: body.pkz !== undefined ? body.pkz : row.pkz,
      dwzIndex: body.dwzIndex !== undefined ? body.dwzIndex : row.dwzIndex,
      email: body.email !== undefined ? body.email : row.email,
    };
    const teamNumber = body.teamNumber !== undefined ? body.teamNumber : row.teamNumber;
    const reserveTeamNumber = body.reserveTeamNumber !== undefined ? body.reserveTeamNumber : row.reserveTeamNumber;
    if (teamNumber !== null && teamNumber === reserveTeamNumber) return lineupRefusal("squadReserveSameTeam");
    const reserveRank =
      reserveTeamNumber === null
        ? null
        : body.reserveRank !== undefined && body.reserveRank !== null
          ? body.reserveRank
          : reserveTeamNumber === row.reserveTeamNumber && row.reserveRank !== null
            ? row.reserveRank
            : nextReserveRank(ctx.entries, { leagueClubId: row.leagueClubId, number: reserveTeamNumber }, row.id);
    const personChanged = (Object.keys(person) as (keyof typeof person)[]).some((k) => body[k] !== undefined);
    if (personChanged) {
      // One person, one place on a club's list (review finding m10).
      const twice = samePersonOnList(person, ctx.entries.filter((o) => o.leagueClubId === row.leagueClubId), row.id);
      if (twice) return lineupRefusal("squadPersonOnList", { name: person.name, other: twice.name });
    }
    // The facts the director decided on that this change alters (Phase 5 review M3).
    const listChanged = changedDecisionFields(row, {
      ...person,
      teamNumber,
      reserveTeamNumber,
      reserveRank,
      ...(body.isGuest !== undefined ? { isGuest: body.isGuest } : {}),
      validFrom,
      validUntil,
    });
    const reset = director ? null : clubAdminDecisionReset(row.status, listChanged);
    const status = reset?.status ?? body.status ?? row.status;
    const ratingNational = body.ratingNational ?? row.ratingNational;
    const ratingInternational = body.ratingInternational ?? row.ratingInternational;
    const isGuest = body.isGuest ?? row.isGuest;
    const after = ctx.entries.map((e) =>
      e.id === row.id ? { ...e, ...person, teamNumber, reserveTeamNumber, reserveRank, isGuest, status, ratingNational, ratingInternational } : e,
    );
    const judged = await judgeSquadWrite(tx, ctx, {
      eventId: id,
      via: access.via,
      after,
      written: [row.id],
      clubId: row.leagueClubId,
      season,
      now,
      name: person.name,
      // The deadline / window bind the club side; the director's change of an entry is a correction.
      timing: listChanged.length > 0 ? "clubAdmin" : false,
      label: await squadTeamsLabel(access, ctx),
    });
    if (judged.refusal) return lineupRefusal(judged.refusal.key, judged.refusal.params, 409);
    const answer = pickBlockToAnswer(judged.blocks, acks);
    if (answer) await squadBlocked(access, answer, id);
    const updated = await tx.squadEntry.update({
      where: { id: entryId },
      data: {
        ...person,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.federation !== undefined ? { federation: body.federation } : {}),
        ...(body.sex !== undefined ? { sex: body.sex } : {}),
        ratingNational,
        ratingInternational,
        teamNumber,
        reserveTeamNumber,
        reserveRank,
        isGuest,
        validFrom,
        validUntil,
        status,
        ...(reset
          ? { approvedAt: null, approvedById: null }
          : body.status !== undefined && body.status !== row.status
          ? status === "APPROVED"
            ? { approvedAt: now, approvedById: session.user?.id ?? null }
            : { approvedAt: null, approvedById: null }
          : {}),
      },
    });
    const decided = row.lateEntry && body.status !== undefined && body.status !== row.status && (status === "APPROVED" || status === "REJECTED") ? status : null;
    return { updated, decided };
  }, TOURNAMENT_WRITE_TX);
  if (decided) await notifyLateEntryDecision({ eventId: id, entryId, decision: decided, locale: await getLocale() });
  return NextResponse.json(squadListEntryOf(updated));
});

/**
 * Delete a squad entry (the ranks below move up). An entry that played a
 * board keeps its record: SQUAD_ENTRY_FIELDED (class ii) — end its
 * validity instead (`validUntil`; § 12 (2) Satz 3: a player is struck only
 * if never nominated). A club admin's delete is a change of the list like a
 * reorder (final review): before round 1 after the squad deadline it is
 * SQUAD_AFTER_DEADLINE, from round 1 outside the window a plain 409, a
 * team-list rule it breaks a block (all director only), and every decided
 * entry whose rank moves up goes back to PENDING. The director deletes as
 * the correction of a list (no block but SQUAD_ENTRY_FIELDED).
 */
export const DELETE = route<Params>("DELETE /api/league/seasons/[id]/squads/[entryId]", { ns: "common" }, async (_request, { id, entryId }) => {
  const pre = await squadAccessPrecheck(id);
  const season = await requireSquadSeason(id);
  const found = await db.squadEntry.findFirst({ where: { id: entryId, eventId: id }, select: { leagueClubId: true, name: true } });
  const access = await squadAccessForClub(pre, id, found?.leagueClubId);
  if (!found) return lineupRefusal("squadEntryNotFound", {}, 404);
  const now = new Date();
  const gone = await db.$transaction(async (tx) => {
    const list = await lockClubSquad(tx, id, found.leagueClubId);
    // Deleted meanwhile (a concurrent request).
    if (!list.some((r) => r.id === entryId)) return true;
    if (await entryFielded(tx, entryId, id)) blocked(entryFieldedBlock(found.name), id);
    const rest = list.filter((r) => r.id !== entryId);
    const ctx = await loadSquadRuleContext(tx, id);
    const rankOf = new Map(rest.map((r, i) => [r.id, i + 1]));
    const after = ctx.entries.filter((e) => e.id !== entryId).map((e) => (rankOf.has(e.id) ? { ...e, rank: rankOf.get(e.id)! } : e));
    // The window of the teams the entry was on; the remaining lists' rules (a
    // club admin; the director's delete is the correction of a list).
    const judged = await judgeSquadWrite(tx, ctx, {
      eventId: id,
      via: access.via,
      after,
      written: [entryId],
      clubId: found.leagueClubId,
      season,
      now,
      name: found.name,
      timing: "clubAdmin",
      label: await squadTeamsLabel(access, ctx),
    });
    if (judged.refusal) return lineupRefusal(judged.refusal.key, judged.refusal.params, 409);
    if (access.via === "clubAdmin") {
      const answer = pickBlockToAnswer(judged.blocks, new Set());
      if (answer) await squadBlocked(access, answer, id);
      const moved = rest.filter((r, i) => r.rank !== i + 1).map((r) => r.id);
      if (moved.length > 0) {
        await tx.squadEntry.updateMany({
          where: { id: { in: moved }, status: { not: "PENDING" } },
          data: { status: "PENDING", approvedAt: null, approvedById: null },
        });
      }
    }
    // A player materialised from it (never fielded) keeps its row and the
    // value (no foreign key): no tournament row is written here, so the
    // route stays clear of a checked-out division.
    await tx.squadEntry.delete({ where: { id: entryId } });
    await writeRanks(tx, rest);
    return false;
  }, TOURNAMENT_WRITE_TX);
  if (gone) return lineupRefusal("squadEntryNotFound", {}, 404);
  return new NextResponse(null, { status: 204 });
});
