/**
 * Writing a league match's lineup (docs/plans/team-leagues.md, Phase 4): the
 * submitted boards resolved against the team's squad, the rule violations as
 * explained blocks, the players materialised from the squad list, the
 * `MatchLineup` row, and — once both sides have a lineup — the match's
 * boards built from the two lineups (`buildMatchBoards`, fixed board
 * positions: a board left empty is lost by forfeit where it is).
 *
 * The writers take `tx` and do no audit (the route logs). Lock order
 * (src/lib/rounds/lock.ts): the route locks the match's Round row first;
 * here the rows under it are written (the match's boards deleted, the match
 * and the lineup row held); a materialisation then takes every Player row of
 * the division (`lockTournamentPlayers`) and the Tournament row
 * (`nextStartingRank`) before it reads which squad entries are players
 * already (review finding m4: two lineups in different rounds naming the same
 * new entry take turns there); after it only new rows are created and rows
 * already held are written.
 *
 * Who a squad entry is in the division (review finding m4): the Player row
 * materialised from it (`Player.squadEntryId`), else a player of the division
 * who is the same person (`isSamePerson`: a roster entered before league mode
 * was switched on, an import) — linked, not copied. A person plays for one
 * team per division (one Player row, one TeamMember): fielding him for a
 * second team of his club in the same division is the explained
 * LINEUP_PLAYER_OTHER_TEAM block (class ii).
 */
import { OPEN_REPORT_COLUMNS } from "./match-report-apply";
import { Prisma, type LineupSide } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { isSamePerson } from "@/lib/event/moved-out";
import { buildMatchBoards, type MatchBoards } from "@/lib/pairing/team-board-generator";
import { lockTournamentPlayers } from "@/lib/rounds/lock";
import { nextStartingRank } from "@/lib/starting-rank";
import { personKey, type LineupEntry, type SquadListEntry } from "./lineup-entries";
import { findingsValue, lineupStageOnly, sameFindings, type LineupFinding } from "./lineup-findings";
import type { MatchLineupContext } from "./lineup-load";
import {
  LINEUP_RULE_BLOCKS,
  RESULT_RULES,
  type LineupRule,
  type LineupSideKey,
  type LineupViolation,
} from "./lineup-rules";

type Tx = Prisma.TransactionClient;

export const SIDE_OF: Record<LineupSideKey, LineupSide> = { home: "HOME", away: "AWAY" };

/** A submitted board (`lineupSubmitSchema`). */
export interface SubmittedSeat {
  board: number;
  squadEntryId?: string | null;
  playerId?: string | null;
}

export type LineupResolveError =
  | { key: "lineupBoardOutOfRange"; params: { board: number; max: number } }
  | { key: "lineupSquadEntryNotInClub"; params: { board: number } }
  | { key: "lineupPlayerNotInTeam"; params: { board: number } }
  | { key: "lineupPlayerWithdrawn"; params: { board: number; name: string } };

/** The identity keys a player of the division is matched to a squad entry with (`isSamePerson`). */
export interface PersonIdentity {
  name: string;
  fideId?: string | null;
  nationalId?: string | null;
  pkz?: string | null;
  dwzIndex?: number | null;
  birthDate?: Date | string | null;
  email?: string | null;
  userId?: string | null;
}

const identityOf = (p: PersonIdentity) => ({
  name: p.name,
  fideId: p.fideId ?? null,
  nationalId: p.nationalId ?? null,
  pkz: p.pkz ?? null,
  dwzIndex: p.dwzIndex ?? null,
  birthDate: p.birthDate ? new Date(p.birthDate) : null,
  email: p.email ?? null,
  userId: p.userId ?? null,
});

/** Whether a player and a squad entry are the same person (the identity keys of an event). */
export function samePersonAsEntry(player: PersonIdentity, entry: PersonIdentity): boolean {
  return isSamePerson(identityOf(player), identityOf(entry));
}

/**
 * The squad entry a player of the division stands for: the one it was
 * materialised from, else the only entry of the list that is the same person
 * (a roster entered before league mode; two candidates = none, never guessed).
 */
export function squadEntryOfPlayer(
  player: PersonIdentity & { squadEntryId: string | null },
  squad: readonly (SquadListEntry & PersonIdentity)[],
): SquadListEntry | undefined {
  if (player.squadEntryId) return squad.find((e) => e.id === player.squadEntryId);
  const same = squad.filter((e) => samePersonAsEntry(player, e));
  return same.length === 1 ? same[0] : undefined;
}

/** The team of a side (null: the bye's empty side). */
export function teamOfSide(ctx: MatchLineupContext, side: LineupSideKey) {
  return side === "home" ? ctx.match.homeTeam : ctx.match.awayTeam;
}

/**
 * The submitted boards as lineup entries: a squad entry of the team's club
 * with its facts, or a player of the team (with the facts of the squad
 * entry the player was materialised from, if any). `playerId` is null for a
 * squad entry not yet a player of the division (materialised on save).
 */
/** A player of the team as the resolver reads it (`loadTeamPlayers`). */
export interface TeamPlayerRow extends PersonIdentity {
  id: string;
  name: string;
  squadEntryId: string | null;
  teamId: string | null;
  active?: boolean;
}

export function resolveSubmittedSeats(
  ctx: MatchLineupContext,
  side: LineupSideKey,
  seats: readonly SubmittedSeat[],
  teamPlayers: readonly TeamPlayerRow[],
): { ok: true; entries: LineupEntry[] } | { ok: false; error: LineupResolveError } {
  const squad = ctx.squads[side]?.entries ?? [];
  const team = teamOfSide(ctx, side)!;
  const byEntry = new Map<string, SquadListEntry>(squad.map((e) => [e.id, e]));
  // A team player stands for the squad entry it was materialised from, or the
  // one that is the same person (`squadEntryOfPlayer`): picking either is the
  // same seat, never a second row of the person.
  const entryOfPlayer = new Map<string, SquadListEntry | undefined>(teamPlayers.map((p) => [p.id, squadEntryOfPlayer(p, squad)]));
  const playerBySquad = new Map<string, TeamPlayerRow>();
  for (const p of teamPlayers) {
    const e = entryOfPlayer.get(p.id);
    if (e && !playerBySquad.has(e.id)) playerBySquad.set(e.id, p);
  }
  const playerById = new Map(teamPlayers.map((p) => [p.id, p]));
  const withdrawn = (board: number, player: TeamPlayerRow) =>
    ({ ok: false, error: { key: "lineupPlayerWithdrawn", params: { board, name: player.name } } }) as const;
  const entries: LineupEntry[] = [];
  for (const seat of [...seats].sort((a, b) => a.board - b.board)) {
    if (seat.board > ctx.division.boardCount) {
      return { ok: false, error: { key: "lineupBoardOutOfRange", params: { board: seat.board, max: ctx.division.boardCount } } };
    }
    if (seat.squadEntryId) {
      const e = byEntry.get(seat.squadEntryId);
      if (!e) return { ok: false, error: { key: "lineupSquadEntryNotInClub", params: { board: seat.board } } };
      const player = playerBySquad.get(e.id);
      if (player && player.teamId === team.id && player.active === false) return withdrawn(seat.board, player);
      entries.push({
        board: seat.board,
        playerId: player && player.teamId === team.id ? player.id : null,
        squadEntryId: e.id,
        name: e.name,
        rank: e.rank,
        teamNumber: e.teamNumber,
        reserveTeamNumber: e.reserveTeamNumber,
        isGuest: e.isGuest,
      });
      continue;
    }
    const player = seat.playerId ? playerById.get(seat.playerId) : undefined;
    if (!player || player.teamId !== team.id) return { ok: false, error: { key: "lineupPlayerNotInTeam", params: { board: seat.board } } };
    if (player.active === false) return withdrawn(seat.board, player);
    const e = entryOfPlayer.get(player.id);
    entries.push({
      board: seat.board,
      playerId: player.id,
      squadEntryId: e?.id ?? null,
      name: e?.name ?? player.name,
      rank: e?.rank ?? null,
      teamNumber: e?.teamNumber ?? null,
      reserveTeamNumber: e?.reserveTeamNumber ?? null,
      isGuest: e?.isGuest ?? false,
    });
  }
  return { ok: true, entries };
}

/**
 * The explained blocks of a side's violations: one per rule (its boards and
 * players named together), ack = the block code. `names` maps a person key
 * to the name shown. Rules about results are left out (a lineup is saved
 * before any result).
 */
export function lineupBlocks(
  violations: readonly LineupViolation[],
  input: { teamName: string; names: ReadonlyMap<string, string> },
): BlockInstance[] {
  const byRule = new Map<LineupRule, LineupViolation[]>();
  for (const v of violations) {
    if (RESULT_RULES.has(v.rule)) continue;
    byRule.set(v.rule, [...(byRule.get(v.rule) ?? []), v]);
  }
  return [...byRule].map(([rule, list]) => {
    const boards = [...new Set(list.flatMap((v) => v.boards ?? (v.board === null ? [] : [v.board])))].sort((a, b) => a - b);
    const players = [...new Set(list.map((v) => (v.person ? (input.names.get(v.person) ?? "") : "")).filter((n) => n !== ""))];
    const first = list[0].params ?? {};
    const params = {
      team: input.teamName,
      boards: boards.join(", ") || "–",
      players: players.join(", ") || "–",
      count: first.count ?? list.length,
      limit: first.limit ?? 0,
    };
    return {
      code: LINEUP_RULE_BLOCKS[rule],
      error: { ns: "leagueApi", key: "lineupRuleViolated", params: { team: params.team, boards: params.boards } },
      params,
      extra: { violations: list },
    } satisfies BlockInstance;
  });
}

/** Whether a board of the match is decided or played online (the lineup can no longer change its boards). */
export function lockedBoard(ctx: MatchLineupContext): number | null {
  const b = ctx.match.boardPairings.find(
    (bp) => (bp.result !== "NOT_PLAYED" && bp.blackPlayerId !== null) || bp.onlineGame !== null,
  );
  return b ? b.boardNumber : null;
}

/** The squad entry rows a materialisation reads (live rows on the server, the snapshot offline). */
function squadEntryOf(ctx: MatchLineupContext, side: LineupSideKey, id: string): SquadListEntry | undefined {
  return ctx.squads[side]?.entries.find((e) => e.id === id);
}

export interface WriteLineupInput {
  ctx: MatchLineupContext;
  side: LineupSideKey;
  entries: LineupEntry[];
  acceptedRules: readonly string[];
  /**
   * Phase 5: a captain's lineup that breaks rules the captain cannot accept —
   * stored with these block codes, waiting for the director: no boards are
   * built from it (nor from the other side's while this one waits). The
   * director's submission clears them (empty list, the default).
   */
  openBlocks?: readonly string[];
  /**
   * League WTO port, phase 4: the findings of the submission (a captain's
   * breaches under WARN, the blocks the director accepted) — stored on the
   * lineup, replacing what it held (a new lineup starts its findings over,
   * as its boards and report do). Empty = none.
   */
  findings?: readonly LineupFinding[];
  submittedById: string | null;
  now: Date;
}

export type WriteLineupResult =
  | { ok: true; entries: LineupEntry[]; boardsBuilt: boolean; createdPlayers: number; linkedPlayers: number }
  | { ok: false; error: { key: "lineupStalePlayer"; params: { team: string; board: number; name: string } } }
  | { ok: false; error: { key: "lineupPlayerWithdrawn"; params: { board: number; name: string } } }
  | { ok: false; block: BlockInstance };

/** The members a lineup seats: each staffed board's player on its own board. */
function lineupMembers(list: readonly LineupEntry[]) {
  return list.filter((e) => e.playerId !== null).map((e) => ({ playerId: e.playerId!, boardNumber: e.board }));
}

/**
 * The boards of a match from its two lineups (`buildMatchBoards` with fixed
 * board positions: a lineup board stays its board, an empty seat is lost by
 * forfeit where it is). One definition for the lineup writer and the team
 * pairing editor (a match that keeps its two teams keeps its lineups).
 */
export function lineupMatchBoards(
  home: readonly LineupEntry[],
  away: readonly LineupEntry[],
  division: { boardCount: number; colorForHome: MatchBoardSettings["colorForHome"]; allBoardsSameColor: boolean },
): MatchBoards {
  return buildMatchBoards(lineupMembers(home), lineupMembers(away), division, { fixedBoards: true });
}

type MatchBoardSettings = Parameters<typeof buildMatchBoards>[2];

/** Write a match's boards and score from its two lineups (the match has no boards now). */
export async function writeLineupBoards(
  tx: Tx,
  matchId: string,
  home: readonly LineupEntry[],
  away: readonly LineupEntry[],
  division: MatchBoardSettings,
): Promise<void> {
  const built = lineupMatchBoards(home, away, division);
  if (built.boards.length > 0) {
    await tx.boardPairing.createMany({ data: built.boards.map((b) => ({ ...b, teamPairingId: matchId })) });
  }
  await tx.teamPairing.update({ where: { id: matchId }, data: { homeScore: built.homeScore, awayScore: built.awayScore } });
}

/**
 * The first entry of a stored lineup whose player is no longer a player of
 * the side's team (deleted, moved to another tournament, taken off the
 * roster) — review finding m5: the boards are never built with a dead or
 * foreign player; the lineup has to be changed first.
 */
export async function staleLineupEntry(
  tx: Pick<Tx, "teamMember">,
  entries: readonly LineupEntry[],
  teamId: string,
): Promise<LineupEntry | null> {
  const ids = entries.map((e) => e.playerId).filter((id): id is string => id !== null);
  if (ids.length === 0) return null;
  const members = await tx.teamMember.findMany({ where: { playerId: { in: ids } }, select: { playerId: true, teamId: true } });
  const teamOf = new Map(members.map((m) => [m.playerId, m.teamId]));
  return entries.find((e) => e.playerId !== null && teamOf.get(e.playerId) !== teamId) ?? null;
}

/** LINEUP_PLAYER_OTHER_TEAM (class ii): the person already plays for another team of the division. */
export function playerOtherTeamBlock(params: { name: string; board: number; team: string; otherTeam: string }): BlockInstance {
  return {
    code: "LINEUP_PLAYER_OTHER_TEAM",
    error: { ns: "leagueApi", key: "lineupSquadPlayerInOtherTeam", params: { board: params.board } },
    params,
  };
}

const PLAYER_MATCH_SELECT = {
  id: true,
  name: true,
  squadEntryId: true,
  active: true,
  fideId: true,
  nationalId: true,
  pkz: true,
  dwzIndex: true,
  birthDate: true,
  email: true,
  userId: true,
  teamMember: { select: { teamId: true, team: { select: { name: true } } } },
} as const satisfies Prisma.PlayerSelect;

type DivisionPlayer = Prisma.PlayerGetPayload<{ select: typeof PLAYER_MATCH_SELECT }>;

/**
 * Save one side's lineup (see the file comment for the order of writes).
 * The match's boards are rebuilt when both sides then have a lineup;
 * otherwise a match keeps no boards (its boards wait for the other lineup).
 * Refusals roll the caller's transaction back (it exits on them).
 */
export async function writeLineup(tx: Tx, input: WriteLineupInput): Promise<WriteLineupResult> {
  const { ctx, side } = input;
  const matchId = ctx.match.id;
  const otherSide: LineupSideKey = side === "home" ? "away" : "home";
  const other = ctx.lineups[otherSide];
  const otherTeam = teamOfSide(ctx, otherSide);
  const openBlocks = [...(input.openBlocks ?? [])];
  const findings = (findingsValue(input.findings ?? []) ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull;
  // Boards are built only from two lineups neither of which waits for the director.
  const buildsBoards = other !== null && other.openBlocks.length === 0 && openBlocks.length === 0;

  // The other side's stored lineup is checked before anything is written
  // (review finding m5): a player it names may have been deleted or moved
  // since; the boards are never built with them.
  if (other && otherTeam) {
    const stale = await staleLineupEntry(tx, other.entries, otherTeam.id);
    if (stale) return { ok: false, error: { key: "lineupStalePlayer", params: { team: otherTeam.name, board: stale.board, name: stale.name } } };
  }

  // Rows under the round first: the match's boards go (rebuilt below, or
  // none until the other lineup), the match row and the lineup row are held.
  // The match report starts over with the boards (Phase 5 review M6): a
  // CONFIRMED / APPROVED report of the old boards would decide a match whose
  // new boards have no result (`reportDecidesMatch`).
  await tx.boardPairing.deleteMany({ where: { teamPairingId: matchId } });
  await tx.teamPairing.update({ where: { id: matchId }, data: { homeScore: 0, awayScore: 0, ...OPEN_REPORT_COLUMNS } });
  // League WTO port, phase 4: the other lineup's report findings and any
  // sanction went with the boards (their official scores are gone).
  if (other) {
    const kept = lineupStageOnly(other.findings);
    if (!sameFindings(kept, other.findings)) {
      await tx.matchLineup.update({
        where: { id: other.id },
        data: { findings: (findingsValue(kept) ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull },
      });
    }
  }
  const lineup = await tx.matchLineup.upsert({
    where: { teamPairingId_side: { teamPairingId: matchId, side: SIDE_OF[side] } },
    create: {
      tournamentId: ctx.division.id,
      teamPairingId: matchId,
      side: SIDE_OF[side],
      entries: input.entries as unknown as Prisma.InputJsonValue,
      acceptedRules: [...input.acceptedRules],
      openBlocks,
      findings,
      submittedById: input.submittedById,
      submittedAt: input.now,
    },
    update: {
      entries: input.entries as unknown as Prisma.InputJsonValue,
      acceptedRules: [...input.acceptedRules],
      openBlocks,
      findings,
      submittedById: input.submittedById,
      submittedAt: input.now,
    },
    select: { id: true },
  });

  const entries = input.entries.map((e) => ({ ...e }));
  // A team player picked as a squad entry (the same person, entered without
  // the squad list — `squadEntryOfPlayer`) is linked to it: the season's
  // counts find the person by the entry (review finding m4).
  const toLink = entries.filter((e) => e.playerId !== null && e.squadEntryId !== null);
  let linkedSeats = 0;
  if (toLink.length > 0) {
    const unlinked = await tx.player.findMany({
      where: { tournamentId: ctx.division.id, id: { in: toLink.map((e) => e.playerId!) }, squadEntryId: null },
      select: { id: true },
    });
    for (const row of unlinked) {
      const e = toLink.find((x) => x.playerId === row.id)!;
      await tx.player.update({ where: { id: row.id }, data: { squadEntryId: e.squadEntryId } });
      linkedSeats++;
    }
  }
  // Final review M1: a lineup waiting for the director (open blocks) makes
  // no Player rows — the entries it fields may be unapproved; the director's
  // acceptance (a new submission) materialises them. Existing rows are still
  // checked (another team, withdrawn) and linked to the seats.
  const materialised = await materialiseSquadEntries(tx, ctx, side, entries, { create: openBlocks.length === 0 });
  if (!materialised.ok) return materialised;
  if (materialised.changed) {
    await tx.matchLineup.update({ where: { id: lineup.id }, data: { entries: entries as unknown as Prisma.InputJsonValue } });
  }

  if (other && buildsBoards) {
    const homeEntries = side === "home" ? entries : other.entries;
    const awayEntries = side === "away" ? entries : other.entries;
    await writeLineupBoards(tx, matchId, homeEntries, awayEntries, ctx.division);
  }
  return { ok: true, entries, boardsBuilt: buildsBoards, createdPlayers: materialised.created, linkedPlayers: materialised.linked + linkedSeats };
}

/**
 * The squad entries of a lineup that are not players of the team yet, as
 * players of the division: the row materialised from the entry, else the
 * same person's row (linked: `squadEntryId` set), else a new Player +
 * TeamMember. Reads under every Player row of the division and the
 * Tournament row (two submissions naming one new entry take turns; the
 * second finds the first one's row). Fills `entries[].playerId`.
 * `create: false` (a lineup with open blocks, final review M1): only the
 * entry's existing row is used; nothing is created or linked, a seat without
 * a row keeps `playerId` null.
 * The entry's e-mail is not copied to the player (final review M1): it is
 * the club's contact data, not the division's.
 */
async function materialiseSquadEntries(
  tx: Tx,
  ctx: MatchLineupContext,
  side: LineupSideKey,
  entries: LineupEntry[],
  opts: { create: boolean },
): Promise<
  | { ok: true; changed: boolean; created: number; linked: number }
  | { ok: false; block: BlockInstance }
  | { ok: false; error: { key: "lineupPlayerWithdrawn"; params: { board: number; name: string } } }
> {
  const missing = entries.filter((e) => e.playerId === null && e.squadEntryId !== null);
  if (missing.length === 0) return { ok: true, changed: false, created: 0, linked: 0 };
  const team = teamOfSide(ctx, side)!;
  await lockTournamentPlayers(tx, ctx.division.id);
  let rank = await nextStartingRank(tx, ctx.division.id);
  const players: DivisionPlayer[] = await tx.player.findMany({ where: { tournamentId: ctx.division.id }, select: PLAYER_MATCH_SELECT });
  const bySquad = new Map(players.filter((p) => p.squadEntryId).map((p) => [p.squadEntryId!, p]));
  // Final review: a link that names no squad entry of this season (a row
  // restored from a backup of another season or server, an entry deleted
  // since) is stale — such a row is matched by person like an unlinked one,
  // instead of getting a second row of the same person.
  const linkedIds = [...bySquad.keys()];
  const liveIds =
    opts.create && linkedIds.length > 0
      ? new Set(
          (await tx.squadEntry.findMany({ where: { id: { in: linkedIds }, ...(ctx.season ? { eventId: ctx.season.id } : {}) }, select: { id: true } })).map((r) => r.id),
        )
      : new Set(linkedIds);
  const unlinked = (x: DivisionPlayer) => x.squadEntryId === null || !liveIds.has(x.squadEntryId);
  let boardNumber = await tx.teamMember.count({ where: { teamId: team.id } });
  let created = 0;
  let linked = 0;
  let changed = false;
  for (const e of missing) {
    const s = squadEntryOf(ctx, side, e.squadEntryId!)!;
    let p: DivisionPlayer | undefined = bySquad.get(s.id);
    if (!p && opts.create) {
      // A row of the same person entered without the squad list (before
      // league mode, an import): one candidate only, never guessed.
      const same = players.filter((x) => unlinked(x) && samePersonAsEntry(x, s));
      if (same.length === 1) {
        p = same[0];
        await tx.player.update({ where: { id: p.id }, data: { squadEntryId: s.id } });
        if (p.squadEntryId) bySquad.delete(p.squadEntryId);
        p.squadEntryId = s.id;
        liveIds.add(s.id);
        bySquad.set(s.id, p);
        linked++;
      }
    }
    if (p?.teamMember && p.teamMember.teamId !== team.id) {
      return { ok: false, block: playerOtherTeamBlock({ name: s.name, board: e.board, team: team.name, otherTeam: p.teamMember.team.name }) };
    }
    if (p && p.active === false) {
      return { ok: false, error: { key: "lineupPlayerWithdrawn", params: { board: e.board, name: s.name } } };
    }
    if (!p && !opts.create) continue;
    if (!p) {
      const row = await tx.player.create({
        data: {
          tournamentId: ctx.division.id,
          name: s.name,
          title: s.title,
          ratingNational: s.ratingNational,
          ratingInternational: s.ratingInternational,
          // A match exists, so round 1 was generated and the start ratings
          // are frozen: the new row takes them at once (as a late entry).
          ratingNationalAtStart: s.ratingNational,
          ratingInternationalAtStart: s.ratingInternational,
          fideId: s.fideId,
          nationalId: s.nationalId,
          pkz: s.pkz,
          dwzIndex: s.dwzIndex,
          birthDate: s.birthDate ? new Date(s.birthDate) : null,
          federation: s.federation,
          sex: s.sex,
          startingRank: rank++,
          squadEntryId: s.id,
        },
        select: PLAYER_MATCH_SELECT,
      });
      created++;
      p = row;
      bySquad.set(s.id, row);
    }
    if (!p.teamMember) {
      if (!opts.create) continue;
      await tx.teamMember.create({ data: { teamId: team.id, playerId: p.id, boardNumber: ++boardNumber } });
      p.teamMember = { teamId: team.id, team: { name: team.name } };
    }
    e.playerId = p.id;
    changed = true;
  }
  return { ok: true, changed, created, linked };
}

/** Withdraw one side's lineup: the row goes, and so do the match's boards (they wait for two lineups again). */
export async function deleteLineup(tx: Tx, ctx: MatchLineupContext, side: LineupSideKey): Promise<boolean> {
  const row = ctx.lineups[side];
  if (!row) return false;
  await tx.boardPairing.deleteMany({ where: { teamPairingId: ctx.match.id } });
  // The report starts over with the boards (Phase 5 review M6).
  await tx.teamPairing.update({ where: { id: ctx.match.id }, data: { homeScore: 0, awayScore: 0, ...OPEN_REPORT_COLUMNS } });
  await tx.matchLineup.delete({ where: { id: row.id } });
  return true;
}

/** Person key → name, for the block texts. */
export function personNames(entries: readonly LineupEntry[]): Map<string, string> {
  // Also `board:<n>` → the name on that board: a violation of a board names no person (board order).
  return new Map(entries.flatMap((e) => [[personKey(e), e.name] as const, [`board:${e.board}`, e.name] as const]));
}
