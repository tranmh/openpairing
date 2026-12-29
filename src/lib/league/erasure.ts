/**
 * A profile erasure's reach into team-league data (final review M3). The
 * erasure (`executeErasure`, jobs/profile-erasure-cron.ts) anonymises the
 * person's Player rows; the league keeps the same person in two more places:
 *
 * - `SquadEntry` rows of a club's squad list (name, FIDE id, national id,
 *   member key, birth date, e-mail): the entries the erased Player rows were
 *   materialised from (`Player.squadEntryId`) and every entry carrying the
 *   erased profile's identity key. Anonymised in place — name to the
 *   profile's anonymous name, identity and contact facts cleared — so a
 *   lineup that fields the entry later materialises no identified row; rank,
 *   team number, ratings and the director's decision stay (the club's
 *   registration, not the person).
 * - `MatchLineup.entries[].name`: the name at submission. Replaced by the
 *   anonymous name on every lineup seat of those entries or Player rows.
 *
 * `loadLeagueErasureTargets` reads before the erasure's locks (the lineups'
 * rounds join the rounds it locks first, src/lib/rounds/lock.ts);
 * `eraseLeagueTraces` writes inside the erasure transaction. The squad
 * snapshots of the affected divisions are refreshed after the commit
 * (`refreshErasedSquadSnapshots`, best effort: a snapshot is rebuilt at every
 * checkout anyway).
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { parsePlayerProfileKey } from "@/lib/profile/key";
import { readLineupEntries } from "./lineup-entries";
import { refreshSquadSnapshots } from "./squad-store";

type Tx = Prisma.TransactionClient;

export interface LeagueErasureTargets {
  squadEntryIds: string[];
  /** The lineups naming an erased entry or player, with their round (locked first). */
  lineups: { id: string; roundId: string; tournamentId: string }[];
  /** The league divisions whose squad snapshots name an erased entry. */
  divisionIds: string[];
}

/** The squad entries of a profile key (pure where clause; null: the key names no column a squad entry has). */
export function squadEntryKeyWhere(profileKey: string, emails: readonly string[]): Prisma.SquadEntryWhereInput | null {
  const parsed = parsePlayerProfileKey(profileKey);
  if (!parsed) return null;
  switch (parsed.type) {
    case "fide":
      return { fideId: parsed.fideId };
    case "dsb":
      return { pkz: parsed.pkz, dwzIndex: parsed.dwzIndex };
    case "nat":
      return { nationalId: parsed.nationalId };
    case "email":
      return emails.length > 0 ? { email: { in: [...emails], mode: "insensitive" } } : null;
  }
}

export async function loadLeagueErasureTargets(
  client: Tx | PrismaClient,
  input: { profileKey: string; playerIds: readonly string[]; emails: readonly string[] },
): Promise<LeagueErasureTargets> {
  const players =
    input.playerIds.length > 0
      ? await client.player.findMany({ where: { id: { in: [...input.playerIds] } }, select: { id: true, tournamentId: true, squadEntryId: true } })
      : [];
  const linked = players.map((p) => p.squadEntryId).filter((id): id is string => !!id);
  const byKey = squadEntryKeyWhere(input.profileKey, input.emails);
  const or: Prisma.SquadEntryWhereInput[] = [];
  if (linked.length > 0) or.push({ id: { in: linked } });
  if (byKey) or.push(byKey);
  const entries = or.length > 0 ? await client.squadEntry.findMany({ where: { OR: or }, select: { id: true, eventId: true } }) : [];
  const squadEntryIds = entries.map((e) => e.id);
  const eventIds = [...new Set(entries.map((e) => e.eventId))];
  const playerIds = new Set(players.map((p) => p.id));
  const entrySet = new Set(squadEntryIds);
  const tournamentIds = [...new Set(players.map((p) => p.tournamentId))];
  if (entrySet.size === 0 && tournamentIds.length === 0) return { squadEntryIds, lineups: [], divisionIds: [] };
  const candidates = await client.matchLineup.findMany({
    where: { OR: [{ tournamentId: { in: tournamentIds } }, ...(eventIds.length > 0 ? [{ tournament: { eventId: { in: eventIds } } }] : [])] },
    select: { id: true, tournamentId: true, entries: true, teamPairing: { select: { roundId: true } } },
  });
  const lineups = candidates
    .filter((l) => readLineupEntries(l.entries).some((e) => (e.squadEntryId && entrySet.has(e.squadEntryId)) || (e.playerId && playerIds.has(e.playerId))))
    .map((l) => ({ id: l.id, roundId: l.teamPairing.roundId, tournamentId: l.tournamentId }));
  const divisions =
    eventIds.length > 0 ? await client.tournament.findMany({ where: { eventId: { in: eventIds }, leagueLineups: true }, select: { id: true } }) : [];
  return { squadEntryIds, lineups, divisionIds: divisions.map((d) => d.id) };
}

/** Inside the erasure transaction, after its round and player locks. Returns the rows written. */
export async function eraseLeagueTraces(
  tx: Tx,
  targets: LeagueErasureTargets,
  input: { anonymousName: string; playerIds: readonly string[] },
): Promise<{ squadEntries: number; lineups: number }> {
  let squadEntries = 0;
  if (targets.squadEntryIds.length > 0) {
    squadEntries = (
      await tx.squadEntry.updateMany({
        where: { id: { in: targets.squadEntryIds } },
        data: { name: input.anonymousName, fideId: null, nationalId: null, pkz: null, dwzIndex: null, birthDate: null, email: null },
      })
    ).count;
  }
  const entrySet = new Set(targets.squadEntryIds);
  const playerSet = new Set(input.playerIds);
  let lineups = 0;
  for (const l of targets.lineups) {
    const row = await tx.matchLineup.findUnique({ where: { id: l.id }, select: { entries: true } });
    if (!row || !Array.isArray(row.entries)) continue;
    let changed = false;
    const next = (row.entries as Record<string, unknown>[]).map((e) => {
      const hit = (typeof e.squadEntryId === "string" && entrySet.has(e.squadEntryId)) || (typeof e.playerId === "string" && playerSet.has(e.playerId));
      if (!hit || e.name === input.anonymousName) return e;
      changed = true;
      return { ...e, name: input.anonymousName };
    });
    if (!changed) continue;
    await tx.matchLineup.update({ where: { id: l.id }, data: { entries: next as unknown as Prisma.InputJsonValue } });
    lineups++;
  }
  return { squadEntries, lineups };
}

/** After the erasure committed: the squad snapshots no longer name the person. */
export async function refreshErasedSquadSnapshots(client: PrismaClient, targets: LeagueErasureTargets): Promise<void> {
  for (const id of targets.divisionIds) {
    try {
      await refreshSquadSnapshots(client, id);
    } catch (err) {
      console.error(`[ProfileErasure] squad snapshot refresh of ${id} failed`, err);
    }
  }
}
