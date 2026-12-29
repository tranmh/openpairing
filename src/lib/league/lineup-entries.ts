/**
 * The stored shapes of Phase 4 (docs/plans/team-leagues.md): a lineup's
 * entries (`MatchLineup.entries`) and a team's squad snapshot
 * (`Team.squadSnapshot`), read leniently (a row of an older shape loses the
 * part it cannot read, never the request), and the bridges from them to the
 * lineup rules (`SquadFacts`, `LineupSeat`). Pure; client and server.
 */
import type { LineupSeat, SquadFacts, SquadStatus } from "./lineup-rules";

/** One staffed board of a stored lineup: the squad facts as they were at submission. */
export interface LineupEntry {
  board: number;
  /** The Player row of the division the entry plays as (materialised from the squad entry). */
  playerId: string | null;
  squadEntryId: string | null;
  name: string;
  rank: number | null;
  teamNumber: number | null;
  /** The team the entry was a reserve of at submission (league WTO port, phase 2); null = none / an older lineup. */
  reserveTeamNumber?: number | null;
  isGuest: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) ? v : null);

export function readLineupEntries(stored: unknown): LineupEntry[] {
  if (!Array.isArray(stored)) return [];
  const out: LineupEntry[] = [];
  for (const raw of stored) {
    if (!isRecord(raw)) continue;
    const board = int(raw.board);
    if (board === null || board < 1) continue;
    out.push({
      board,
      playerId: str(raw.playerId),
      squadEntryId: str(raw.squadEntryId),
      name: typeof raw.name === "string" ? raw.name : "",
      rank: int(raw.rank),
      teamNumber: int(raw.teamNumber),
      reserveTeamNumber: int(raw.reserveTeamNumber),
      isGuest: raw.isGuest === true,
    });
  }
  return out.sort((a, b) => a.board - b.board);
}

/** The person key of a seat across divisions (`LineupSeat.person`). */
export function personKey(entry: { squadEntryId: string | null; playerId: string | null }): string {
  return entry.squadEntryId ?? `player:${entry.playerId ?? "?"}`;
}

/**
 * A squad entry as a team's squad lists it (live `SquadEntry` row or the
 * snapshot): what the lineup dialog shows and the rules and the
 * materialisation read.
 */
export interface SquadListEntry {
  id: string;
  rank: number;
  name: string;
  teamNumber: number | null;
  /** Reserve of this club team (league WTO port, phase 2; § 12 (3)); null = none. */
  reserveTeamNumber: number | null;
  /** Its place among that team's reserves; null = after the numbered ones. */
  reserveRank: number | null;
  isGuest: boolean;
  status: SquadStatus;
  validFrom: string | null;
  validUntil: string | null;
  ratingNational: number;
  ratingInternational: number;
  title: string | null;
  fideId: string | null;
  nationalId: string | null;
  pkz: string | null;
  dwzIndex: number | null;
  birthDate: string | null;
  federation: string | null;
  sex: string | null;
  email: string | null;
}

/**
 * `Team.squadSnapshot`: the club's squad list as the server had it when the
 * division was checked out. (A snapshot of before the WTO port also carries
 * `season` — the season's guest quota and lock-in; those values live in the
 * division's `leagueLineupRules` now, which travels with the tournament, so it
 * is ignored.)
 */
export interface SquadSnapshot {
  version: 1;
  takenAt: string;
  entries: SquadListEntry[];
}

const STATUSES: readonly SquadStatus[] = ["PENDING", "APPROVED", "REJECTED"];

function readEntry(raw: unknown): SquadListEntry | null {
  if (!isRecord(raw)) return null;
  const id = str(raw.id);
  const rank = int(raw.rank);
  if (!id || rank === null) return null;
  return {
    id,
    rank,
    name: typeof raw.name === "string" ? raw.name : "",
    teamNumber: int(raw.teamNumber),
    reserveTeamNumber: int(raw.reserveTeamNumber),
    reserveRank: int(raw.reserveRank),
    isGuest: raw.isGuest === true,
    status: STATUSES.includes(raw.status as SquadStatus) ? (raw.status as SquadStatus) : "PENDING",
    validFrom: str(raw.validFrom),
    validUntil: str(raw.validUntil),
    ratingNational: int(raw.ratingNational) ?? 0,
    ratingInternational: int(raw.ratingInternational) ?? 0,
    title: str(raw.title),
    fideId: str(raw.fideId),
    nationalId: str(raw.nationalId),
    pkz: str(raw.pkz),
    dwzIndex: int(raw.dwzIndex),
    birthDate: str(raw.birthDate),
    federation: str(raw.federation),
    sex: str(raw.sex),
    email: str(raw.email),
  };
}

export function readSquadSnapshot(stored: unknown): SquadSnapshot | null {
  if (!isRecord(stored) || stored.version !== 1 || !Array.isArray(stored.entries)) return null;
  return {
    version: 1,
    takenAt: typeof stored.takenAt === "string" ? stored.takenAt : "",
    entries: stored.entries.map(readEntry).filter((e): e is SquadListEntry => e !== null).sort((a, b) => a.rank - b.rank),
  };
}

/**
 * What a squad snapshot carries of an entry (review finding M2): the rules'
 * facts, what the lineup dialog shows, and the identity keys the binary's
 * materialisation matches a person by (FIDE id, national id, member key,
 * DWZ index) — not the club's contact data (e-mail) or the personal facts
 * the rules never read (birth date, sex, federation). A division arbiter who
 * is not the season's owner checks a division out with its snapshots, and a
 * backup file carries them: neither hands out the club's address book. The
 * push fills the player rows the binary materialised from the live entry
 * (`fillMaterialisedPlayers`).
 */
export function snapshotEntryOf(e: SquadListEntry): SquadListEntry {
  return { ...e, birthDate: null, federation: null, sex: null, email: null };
}

/**
 * A stored snapshot as a backup file carries it: read leniently and written
 * back with the minimal entries (an older snapshot with the full entries is
 * trimmed on the way out). Null when there is none.
 */
export function backupSquadSnapshot(stored: unknown): SquadSnapshot | null {
  const snapshot = readSquadSnapshot(stored);
  return snapshot ? { ...snapshot, entries: snapshot.entries.map(snapshotEntryOf) } : null;
}

/** The parts of a squad entry the rules read (the lineup dialog's JSON carries no more). */
export type SquadFactsSource = Pick<SquadListEntry, "id" | "rank" | "teamNumber" | "reserveTeamNumber" | "reserveRank" | "isGuest" | "status" | "validFrom" | "validUntil">;

/** The rules' view of a squad entry. */
export function squadFactsOf(e: SquadFactsSource): SquadFacts {
  return {
    entryId: e.id,
    rank: e.rank,
    teamNumber: e.teamNumber,
    reserveTeamNumber: e.reserveTeamNumber,
    reserveRank: e.reserveRank,
    isGuest: e.isGuest,
    status: e.status,
    validFrom: e.validFrom,
    validUntil: e.validUntil,
  };
}

/**
 * The seats of a lineup for the rules: a seat with a squad entry reads the
 * squad's current facts (approval and validity may have changed since the
 * submission); an entry no longer on the list keeps the facts it was
 * submitted with, as an approved entry — the director saw it then.
 */
export function seatsOf(entries: readonly LineupEntry[], squad: readonly SquadFactsSource[]): LineupSeat[] {
  const byId = new Map(squad.map((e) => [e.id, e]));
  return entries.map((e) => {
    const live = e.squadEntryId ? byId.get(e.squadEntryId) : undefined;
    const facts: SquadFacts | null = live
      ? squadFactsOf(live)
      : e.squadEntryId && e.rank !== null
        ? {
            entryId: e.squadEntryId,
            rank: e.rank,
            teamNumber: e.teamNumber,
            reserveTeamNumber: e.reserveTeamNumber ?? null,
            reserveRank: null,
            isGuest: e.isGuest,
            status: "APPROVED",
            validFrom: null,
            validUntil: null,
          }
        : null;
    return { board: e.board, person: personKey(e), squad: facts };
  });
}
