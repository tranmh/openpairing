/**
 * Writes the entrants of a further stage from the source's table. Repeatable
 * until the stage has a round: who came over before is kept (with what the
 * director changed there), who is not assigned any more is taken out, and
 * entrants added there by hand stay, seeded last.
 */
import type { Player, Prisma, Tournament } from "@/generated/prisma/client";
import { compareSortKeys, getSortKey } from "@/lib/player-sorting";
import { newRowId } from "@/lib/row-id";
import { lockTournamentPlayers, lockTournamentRow } from "@/lib/rounds/lock";
import { isSystem, isTeamTournament } from "@/lib/tournament-types";
import type { StartBracket } from "@/lib/knockout/split-start";

export interface Transferee {
  id: string;
  bracket: StartBracket | null;
}

type Tx = Prisma.TransactionClient;

function playerCopy(p: Player, id: string, tournamentId: string, startingRank: number, koBracket: StartBracket | null): Prisma.PlayerCreateManyInput {
  return {
    id,
    tournamentId,
    startingRank,
    koBracket,
    name: p.name,
    title: p.title,
    email: p.email,
    ratingNational: p.ratingNational,
    ratingInternational: p.ratingInternational,
    fideId: p.fideId,
    nationalId: p.nationalId,
    pkz: p.pkz,
    dwzIndex: p.dwzIndex,
    birthDate: p.birthDate,
    klassenstufe: p.klassenstufe,
    federation: p.federation,
    sex: p.sex,
    club: p.club,
    clubNumber: p.clubNumber,
    kFactor: p.kFactor,
    type: p.type,
    publicRemark: p.publicRemark,
    staffRemark: p.staffRemark,
    registeredBy: p.registeredBy ?? undefined,
    preferredLocale: p.preferredLocale,
    profileConsent: p.profileConsent,
    acceptedRulesVersion: p.acceptedRulesVersion,
    acceptedPrivacyVersion: p.acceptedPrivacyVersion,
    photoConsent: p.photoConsent,
    userId: p.userId,
  };
}

/** `entrants` in seeding order. False: the stage has a round and was not touched. */
export async function fillFollowUp(tx: Tx, sourceId: string, targetId: string, entrants: readonly Transferee[]): Promise<boolean> {
  await lockTournamentPlayers(tx, targetId);
  await lockTournamentRow(tx, targetId);
  const target = await tx.tournament.findUniqueOrThrow({ where: { id: targetId } });
  if ((await tx.round.count({ where: { tournamentId: targetId, status: { not: "PENDING" } } })) > 0) return false;
  const link = await tx.tournamentFollowUp.findUniqueOrThrow({ where: { targetId } });
  const before = link.entrants as Record<string, string>;
  const entrantMap = isTeamTournament(target.type)
    ? await fillTeams(tx, sourceId, target, entrants, before)
    : await fillPlayers(tx, sourceId, target, entrants, before);
  await tx.tournamentFollowUp.update({ where: { targetId }, data: { entrants: entrantMap, filledAt: new Date() } });

  // Brackets named by the rules mean a split start; numbers set by the director stay.
  const upper = entrants.filter((e) => e.bracket === "WINNER").length;
  const lower = entrants.filter((e) => e.bracket === "LOSER").length;
  if (upper + lower > 0 && target.koBracketFormat === "DOUBLE_ELIMINATION") {
    const set = target.koUpperStartCount !== null || target.koLowerStartCount !== null;
    await tx.tournament.update({
      where: { id: targetId },
      data: { koAllStartUpper: false, ...(set || upper + lower < entrants.length ? {} : { koUpperStartCount: upper, koLowerStartCount: lower }) },
    });
  }
  return true;
}

async function fillPlayers(tx: Tx, sourceId: string, target: Tournament, entrants: readonly Transferee[], before: Record<string, string>) {
  const source = new Map((await tx.player.findMany({ where: { tournamentId: sourceId, id: { in: entrants.map((e) => e.id) } } })).map((p) => [p.id, p]));
  const here = new Set((await tx.player.findMany({ where: { tournamentId: target.id }, select: { id: true } })).map((p) => p.id));
  const kept = new Map(entrants.flatMap((e) => (before[e.id] && here.has(before[e.id]) ? [[e.id, before[e.id]] as const] : [])));
  const gone = Object.values(before).filter((id) => ![...kept.values()].includes(id));
  await tx.player.deleteMany({ where: { tournamentId: target.id, id: { in: gone } } });

  let order = entrants.filter((e) => source.has(e.id));
  // A Swiss (and a WAM) takes its starting list by rating; a bracket and a
  // round robin the order of the places.
  if (isSystem(target.type, "SWISS", "WAM")) {
    const key = getSortKey(target.sortingDisplay);
    order = [...order].sort((a, b) => compareSortKeys(key(source.get(a.id)!), key(source.get(b.id)!)));
  }
  const map: Record<string, string> = {};
  const rows: Prisma.PlayerCreateManyInput[] = [];
  for (const [i, e] of order.entries()) {
    const id = kept.get(e.id) ?? newRowId();
    map[e.id] = id;
    if (kept.has(e.id)) await tx.player.update({ where: { id }, data: { startingRank: i + 1, koBracket: e.bracket } });
    else rows.push(playerCopy(source.get(e.id)!, id, target.id, i + 1, e.bracket));
  }
  await tx.player.createMany({ data: rows });
  const added = await tx.player.findMany({ where: { tournamentId: target.id, id: { notIn: Object.values(map) } }, orderBy: { startingRank: "asc" }, select: { id: true } });
  for (const [i, p] of added.entries()) await tx.player.update({ where: { id: p.id }, data: { startingRank: order.length + i + 1 } });
  return map;
}

async function fillTeams(tx: Tx, sourceId: string, target: Tournament, entrants: readonly Transferee[], before: Record<string, string>) {
  const source = new Map(
    (await tx.team.findMany({ where: { tournamentId: sourceId, id: { in: entrants.map((e) => e.id) } }, include: { members: { include: { player: true }, orderBy: { boardNumber: "asc" } } } })).map((t) => [t.id, t]),
  );
  const here = new Set((await tx.team.findMany({ where: { tournamentId: target.id }, select: { id: true } })).map((t) => t.id));
  const kept = new Map(entrants.flatMap((e) => (before[e.id] && here.has(before[e.id]) ? [[e.id, before[e.id]] as const] : [])));
  const gone = Object.values(before).filter((id) => ![...kept.values()].includes(id));
  if (gone.length > 0) {
    const members = await tx.teamMember.findMany({ where: { teamId: { in: gone } }, select: { playerId: true } });
    await tx.team.deleteMany({ where: { tournamentId: target.id, id: { in: gone } } });
    await tx.player.deleteMany({ where: { tournamentId: target.id, id: { in: members.map((m) => m.playerId) }, teamMember: null } });
  }
  const map: Record<string, string> = {};
  let rank = await tx.player.count({ where: { tournamentId: target.id } });
  const order = entrants.filter((e) => source.has(e.id));
  for (const [i, e] of order.entries()) {
    const team = source.get(e.id)!;
    const existing = kept.get(e.id);
    if (existing) {
      map[e.id] = existing;
      await tx.team.update({ where: { id: existing }, data: { startingRank: i + 1 } });
      continue;
    }
    const id = newRowId();
    map[e.id] = id;
    await tx.team.create({ data: { id, tournamentId: target.id, name: team.name, shortName: team.shortName, startingRank: i + 1, leagueClubId: team.leagueClubId, secondLeagueClubId: team.secondLeagueClubId } });
    const members = team.members.map((m) => ({ player: m.player, boardNumber: m.boardNumber, id: newRowId() }));
    await tx.player.createMany({ data: members.map((m) => playerCopy(m.player, m.id, target.id, ++rank, null)) });
    await tx.teamMember.createMany({ data: members.map((m) => ({ teamId: id, playerId: m.id, boardNumber: m.boardNumber })) });
  }
  const added = await tx.team.findMany({ where: { tournamentId: target.id, id: { notIn: Object.values(map) } }, orderBy: { startingRank: "asc" }, select: { id: true } });
  for (const [i, t] of added.entries()) await tx.team.update({ where: { id: t.id }, data: { startingRank: order.length + i + 1 } });
  return map;
}
