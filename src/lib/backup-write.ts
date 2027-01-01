/**
 * The rows a backup restore / import writes below a tournament, planned in
 * memory and written in batches (altbach-day FINDING-25 / FINDING-27).
 *
 * `planBackupRows` (pure) turns a validated backup into the insert data of
 * every carried model (src/lib/backup-fields.ts), with ids made up front so
 * references (a game's players, a board's match, a slot's group) are
 * resolved before anything is written. `writeBackupRows` then writes each
 * model with `createMany`, parents before children: about twenty statements
 * for any tournament size, instead of one statement per row (a 500-player,
 * 15-round restore used to issue ~4 300 inserts inside one transaction and
 * ran out of Prisma's 5 s default). Shared by both restore routes
 * (`restoreTournamentFromBackup`) and the import route.
 *
 * References are written in the backup by stable keys (a player's starting
 * rank — or its `refRank` when two players share a rank, `backupReferenceKeys`
 * —, a stage's index, a subgroup's name — every id is new after a restore). A reference that names no restored row is dropped, never
 * mis-linked: a game without its white player, a slot without its entrant,
 * a forbidden pair missing a player are left out (a missing black player
 * stays a bye, as before).
 */
import type { Prisma } from "@/generated/prisma/client";
import { Prisma as PrismaNs } from "@/generated/prisma/client";
import {
  BOARD_PAIRING_BACKUP_FIELDS,
  CATEGORY_CONFIG_BACKUP_FIELDS,
  CHECK_IN_BACKUP_FIELDS,
  EXCLUDED_ROUND_BACKUP_FIELDS,
  ONLINE_GAME_BACKUP_FIELDS,
  MATCH_LINEUP_BACKUP_FIELDS,
  PAIRING_BACKUP_FIELDS,
  PLAYER_BACKUP_FIELDS,
  PRIZE_CONFIG_BACKUP_FIELDS,
  REGISTRATION_BACKUP_FIELDS,
  REPORT_LAYOUT_BACKUP_FIELDS,
  ROUND_BACKUP_FIELDS,
  ROUND_SCHEDULE_BACKUP_FIELDS,
  STAGE_BACKUP_FIELDS,
  STAGE_GROUP_BACKUP_FIELDS,
  STAGE_SLOT_BACKUP_FIELDS,
  SUBGROUP_BACKUP_FIELDS,
  TEAM_BACKUP_FIELDS,
  TEAM_MEMBER_BACKUP_FIELDS,
  TEAM_PENALTY_BACKUP_FIELDS,
  TEAM_PAIRING_BACKUP_FIELDS,
  TEAM_REGISTRATION_BACKUP_FIELDS,
  TIEBREAK_CONFIG_BACKUP_FIELDS,
  importColumns,
  type BackupWriteContext,
} from "@/lib/backup-fields";
import { createManyInChunks, newRowId } from "@/lib/row-id";
import { referenceKey } from "@/lib/validations/backup";

type Rec = Record<string, unknown>;
type Row = Record<string, unknown>;

/** The insert data of every carried model, in write order. */
export interface BackupRowPlan {
  /** Columns of the Tournament row that reference restored rows. */
  tournament: { rrHostPlayerId: string | null };
  subgroup: Row[];
  player: Row[];
  team: Row[];
  teamMember: Row[];
  /** A team's point deductions (Team leagues, Phase 2b), after the team. */
  teamPenalty: Row[];
  stage: Row[];
  stageGroup: Row[];
  stageSlot: Row[];
  round: Row[];
  pairing: Row[];
  teamPairing: Row[];
  boardPairing: Row[];
  /** The lineups of league matches (Phase 4), after their match. */
  matchLineup: Row[];
  /** Games played online, after the pairings / boards they belong to. */
  onlineGame: Row[];
  excludedRound: Row[];
  registration: Row[];
  teamRegistration: Row[];
  checkIn: Row[];
  tiebreakConfig: Row[];
  categoryConfig: Row[];
  roundSchedule: Row[];
  reportLayout: Row[];
  forbiddenPair: Row[];
  prizeConfig: Row[];
}

/** The models of a plan in the order they are written (parents first). */
export const BACKUP_WRITE_ORDER = [
  "subgroup",
  "player",
  "team",
  "teamMember",
  "teamPenalty",
  "stage",
  "stageGroup",
  "stageSlot",
  "round",
  "pairing",
  "teamPairing",
  "boardPairing",
  "matchLineup",
  "onlineGame",
  "excludedRound",
  "registration",
  "teamRegistration",
  "checkIn",
  "tiebreakConfig",
  "categoryConfig",
  "roundSchedule",
  "reportLayout",
  "forbiddenPair",
  "prizeConfig",
] as const satisfies readonly Exclude<keyof BackupRowPlan, "tournament">[];

const asArray = (v: unknown): Rec[] => (Array.isArray(v) ? (v as Rec[]) : []);
const asNumber = (v: unknown): number | null => (typeof v === "number" ? v : null);

/** The `_userId` of a registration envelope names the registrant's account: a profile link. */
function withoutUserLink(envelope: unknown): unknown {
  if (envelope === null || typeof envelope !== "object" || Array.isArray(envelope)) return envelope;
  if (!("_userId" in envelope)) return envelope;
  const rest = { ...(envelope as Rec) };
  delete rest._userId;
  return rest;
}

/**
 * The reference keys of a tournament's players (or teams) for its backup.
 * The starting rank is the key — unless two rows share one (data from before
 * starting ranks were kept unique): then every row gets its own `refRank`
 * (its position in the file, 1-based) and references are written with it,
 * so each game stays with its own player on a restore. `refRank` is a key of
 * the file only, no column. Pure.
 */
export function backupReferenceKeys<R extends { id: string; startingRank: number }>(
  rows: readonly R[],
): { idToKey: Map<string, number>; refRankOf: (index: number) => number | undefined } {
  const ranks = rows.map((r) => r.startingRank);
  const ambiguous = new Set(ranks).size !== ranks.length;
  const idToKey = new Map(rows.map((r, i) => [r.id, ambiguous ? i + 1 : r.startingRank]));
  return { idToKey, refRankOf: (index) => (ambiguous ? index + 1 : undefined) };
}

/**
 * Every row a backup writes below `tournamentId`. `ctx` decides the profile
 * links (`BackupWriteContext`); `makeId` gives each planned row its id and is
 * handed the backup row it is made for — a new id by default (a restore or an
 * import), the row's own `id` for the offline sync's id-keeping writers
 * (src/lib/offline/sync-payload.ts), a counter in the tests.
 */
export function planBackupRows(
  tournamentId: string,
  data: Rec,
  ctx: BackupWriteContext,
  makeId: (row: Rec) => string = newRowId,
): BackupRowPlan {
  const plan: BackupRowPlan = {
    tournament: { rrHostPlayerId: null },
    subgroup: [], player: [], team: [], teamMember: [], teamPenalty: [], stage: [], stageGroup: [], stageSlot: [],
    round: [], pairing: [], teamPairing: [], boardPairing: [], matchLineup: [], onlineGame: [], excludedRound: [], registration: [],
    teamRegistration: [], checkIn: [], tiebreakConfig: [], categoryConfig: [], roundSchedule: [],
    reportLayout: [], forbiddenPair: [], prizeConfig: [],
  };
  const columns = (raw: Rec, table: Parameters<typeof importColumns>[1]) => importColumns(raw, table, ctx);

  // Subgroups, by their name (unique per tournament).
  const subgroupByName = new Map<string, string>();
  for (const raw of asArray(data.subgroups)) {
    if (typeof raw.name !== "string" || subgroupByName.has(raw.name)) continue;
    const id = makeId(raw);
    subgroupByName.set(raw.name, id);
    plan.subgroup.push({ ...columns(raw, SUBGROUP_BACKUP_FIELDS), id, tournamentId });
  }

  // Players, by their reference key: `refRank` where the backup wrote one
  // (a tournament with two players of one starting rank), else the starting rank.
  const playerByRank = new Map<number, string>();
  for (const raw of asArray(data.players)) {
    const id = makeId(raw);
    playerByRank.set(referenceKey(raw) as number, id);
    const row: Row = { ...columns(raw, PLAYER_BACKUP_FIELDS), id, tournamentId };
    const subgroupId = typeof raw.subgroupName === "string" ? subgroupByName.get(raw.subgroupName) : undefined;
    if (subgroupId) row.subgroupId = subgroupId;
    if (typeof row.userId === "string" && !ctx.existingUserIds.has(row.userId)) row.userId = null;
    // A claim code is unique across the server: one another tournament's
    // player holds now is left empty (never a unique-violation 500).
    if (typeof row.claimCode === "string" && ctx.heldClaimCodes?.has(row.claimCode)) row.claimCode = null;
    plan.player.push(row);
  }
  const player = (rank: unknown): string | undefined =>
    typeof rank === "number" ? playerByRank.get(rank) : undefined;

  const host = player((data.tournament as Rec | undefined)?.rrHostPlayerRank);
  plan.tournament.rrHostPlayerId = host ?? null;

  // Teams and rosters, by reference key (as players).
  const teamByRank = new Map<number, string>();
  for (const raw of asArray(data.teams)) {
    const id = makeId(raw);
    teamByRank.set(referenceKey(raw) as number, id);
    const team: Row = { ...columns(raw, TEAM_BACKUP_FIELDS), id, tournamentId };
    for (const key of ["leagueClubId", "secondLeagueClubId"] as const) {
      if (typeof team[key] === "string" && ctx.existingLeagueClubIds && !ctx.existingLeagueClubIds.has(team[key] as string)) team[key] = null;
    }
    plan.team.push(team);
    for (const m of asArray(raw.members)) {
      const playerId = player(m.playerRank);
      if (!playerId) continue;
      plan.teamMember.push({ ...columns(m, TEAM_MEMBER_BACKUP_FIELDS), id: makeId(m), playerId, teamId: id });
    }
    for (const p of asArray(raw.penalties)) {
      plan.teamPenalty.push({ ...columns(p, TEAM_PENALTY_BACKUP_FIELDS), id: makeId(p), tournamentId, teamId: id });
    }
  }
  const team = (rank: unknown): string | undefined =>
    typeof rank === "number" ? teamByRank.get(rank) : undefined;

  // The stage pipeline, by index; groups by (stage index, group index).
  const stageByIndex = new Map<number, string>();
  const groupByKey = new Map<string, string>();
  const stages = [...asArray(data.stages)].sort((a, b) => (a.index as number) - (b.index as number));
  for (const raw of stages) stageByIndex.set(raw.index as number, makeId(raw));
  for (const raw of stages) {
    const id = stageByIndex.get(raw.index as number)!;
    const parentIndex = asNumber(raw.parentStageIndex);
    plan.stage.push({
      // Defaults of the format as it always was: an older backup may lack them.
      status: "PENDING",
      rounds: 0,
      config: {},
      isPlayoff: false,
      ...columns(raw, STAGE_BACKUP_FIELDS),
      // `config` is NOT NULL; a backup that wrote null gets the column default.
      ...(raw.config === null ? { config: {} } : {}),
      id,
      tournamentId,
      // A playoff may point at a later index: ids exist up front, so the
      // reference is part of the same insert. A dangling one is dropped.
      parentStageId: parentIndex !== null ? (stageByIndex.get(parentIndex) ?? null) : null,
    });
    for (const g of asArray(raw.groups)) {
      const groupId = makeId(g);
      groupByKey.set(`${raw.index}:${g.index}`, groupId);
      plan.stageGroup.push({ ...columns(g, STAGE_GROUP_BACKUP_FIELDS), id: groupId, stageId: id });
    }
  }
  for (const raw of stages) {
    const stageId = stageByIndex.get(raw.index as number)!;
    for (const slot of asArray(raw.slots)) {
      const playerId = player(slot.playerRank);
      const teamId = team(slot.teamRank);
      if (!playerId && !teamId) continue; // ghost entrant — drop the slot
      const groupIndex = asNumber(slot.groupIndex);
      plan.stageSlot.push({
        ...columns(slot, STAGE_SLOT_BACKUP_FIELDS),
        id: makeId(slot),
        stageId,
        groupId: groupIndex !== null ? (groupByKey.get(`${raw.index}:${groupIndex}`) ?? null) : null,
        playerId: playerId ?? null,
        teamId: teamId ?? null,
      });
    }
  }

  // Rounds with their games, team matches and boards, announced byes.
  for (const r of asArray(data.rounds)) {
    const roundId = makeId(r);
    const stageIndex = asNumber(r.stageIndex);
    plan.round.push({
      ...columns(r, ROUND_BACKUP_FIELDS),
      id: roundId,
      tournamentId,
      // A legacy backup (no `stages`) leaves this null: the self-heal after
      // the transaction stamps it.
      stageId: stageIndex !== null ? (stageByIndex.get(stageIndex) ?? null) : null,
      koManualResolutions: remapResolutions(r.koManualResolutions, player, team),
    });
    // A game played online, nested in its pairing / board.
    const onlineGame = (raw: unknown, key: { pairingId: string } | { boardPairingId: string }) => {
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return;
      plan.onlineGame.push({
        ...restoredOnlineGameState(columns(raw as Rec, ONLINE_GAME_BACKUP_FIELDS)),
        id: makeId(raw as Rec),
        tournamentId,
        roundId,
        ...key,
      });
    };
    for (const p of asArray(r.pairings)) {
      const whitePlayerId = player(p.whitePlayerRank);
      if (!whitePlayerId) continue;
      const pairingId = makeId(p);
      plan.pairing.push({
        ...columns(p, PAIRING_BACKUP_FIELDS),
        id: pairingId,
        roundId,
        whitePlayerId,
        blackPlayerId: player(p.blackPlayerRank) ?? null,
      });
      onlineGame(p.onlineGame, { pairingId });
    }
    for (const [matchIndex, tp] of asArray(r.teamPairings).entries()) {
      const homeTeamId = team(tp.homeTeamRank);
      if (!homeTeamId) continue;
      const teamPairingId = makeId(tp);
      const match: Row = {
        // A backup taken before matchNumber existed: the order in the file.
        matchNumber: matchIndex + 1,
        ...columns(tp, TEAM_PAIRING_BACKUP_FIELDS),
        id: teamPairingId,
        roundId,
        homeTeamId,
        awayTeamId: team(tp.awayTeamRank) ?? null,
      };
      // Team leagues (Phase 3): a venue / host club deleted since the backup
      // leaves the link empty (the venue snapshot still names it).
      dropMissingLink(match, "venueId", ctx.existingVenueIds);
      dropMissingLink(match, "hostClubId", ctx.existingLeagueClubIds);
      plan.teamPairing.push(match);
      for (const bp of asArray(tp.boardPairings)) {
        const whitePlayerId = player(bp.whitePlayerRank);
        if (!whitePlayerId) continue;
        const boardPairingId = makeId(bp);
        plan.boardPairing.push({
          ...columns(bp, BOARD_PAIRING_BACKUP_FIELDS),
          id: boardPairingId,
          teamPairingId,
          whitePlayerId,
          blackPlayerId: player(bp.blackPlayerRank) ?? null,
        });
        onlineGame(bp.onlineGame, { boardPairingId });
      }
      // Team leagues, Phase 4: the match's lineups, player ranks mapped back.
      for (const l of asArray(tp.lineups)) {
        if (l.side !== "HOME" && l.side !== "AWAY") continue;
        plan.matchLineup.push({
          ...columns(l, MATCH_LINEUP_BACKUP_FIELDS),
          id: makeId(l),
          tournamentId,
          teamPairingId,
          entries: importLineupEntries(l.entries, player),
        });
      }
    }
    for (const e of asArray(r.excludedRounds)) {
      const playerId = player(e.playerRank);
      if (!playerId) continue;
      plan.excludedRound.push({ ...columns(e, EXCLUDED_ROUND_BACKUP_FIELDS), id: makeId(e), roundId, playerId });
    }
  }

  // Registrations: the player / team they became (null while pending).
  for (const raw of asArray(data.registrations)) {
    const row: Row = { ...columns(raw, REGISTRATION_BACKUP_FIELDS), id: makeId(raw), tournamentId, playerId: player(raw.playerRank) ?? null };
    if (typeof row.registeredByUserId === "string" && !ctx.existingUserIds.has(row.registeredByUserId)) row.registeredByUserId = null;
    if (!ctx.sameTournament && "playerData" in row) row.playerData = withoutUserLink(row.playerData);
    plan.registration.push(row);
  }
  for (const raw of asArray(data.teamRegistrations)) {
    const row: Row = { ...columns(raw, TEAM_REGISTRATION_BACKUP_FIELDS), id: makeId(raw), tournamentId, teamId: team(raw.teamRank) ?? null };
    if (!ctx.sameTournament && "teamData" in row) row.teamData = withoutUserLink(row.teamData);
    plan.teamRegistration.push(row);
  }
  for (const raw of asArray(data.checkIns)) {
    const playerId = player(raw.playerRank);
    if (!playerId) continue;
    plan.checkIn.push({ ...columns(raw, CHECK_IN_BACKUP_FIELDS), id: makeId(raw), tournamentId, playerId });
  }

  // Configuration tables.
  const legacyBerlin = isBeforeFormat(data.version, 1, 2) && ctx.leagueDivision !== true;
  for (const c of asArray(data.tiebreakConfigs)) {
    const row: Row = { ...columns(c, TIEBREAK_CONFIG_BACKUP_FIELDS), id: makeId(c), tournamentId };
    if (legacyBerlin && row.tiebreakType === "TEAM_BERLIN") row.parameters = legacyTeamBerlinParameters(row.parameters);
    plan.tiebreakConfig.push(row);
  }
  for (const c of asArray(data.categoryConfigs)) {
    const category = columns(c, CATEGORY_CONFIG_BACKUP_FIELDS);
    // A list column takes no NULL: a null in the file is "no prize" (D6.3).
    if (category.prizeAmounts === null) category.prizeAmounts = [];
    plan.categoryConfig.push({ ...category, id: makeId(c), tournamentId });
  }
  for (const s of asArray(data.roundSchedules)) {
    const schedule: Row = { ...columns(s, ROUND_SCHEDULE_BACKUP_FIELDS), id: makeId(s), tournamentId };
    dropMissingLink(schedule, "centralVenueId", ctx.existingVenueIds);
    plan.roundSchedule.push(schedule);
  }
  for (const l of asArray(data.reportLayouts)) {
    plan.reportLayout.push({ ...columns(l, REPORT_LAYOUT_BACKUP_FIELDS), id: makeId(l), tournamentId });
  }
  for (const fp of asArray(data.forbiddenPairs)) {
    const player1Id = player(fp.player1Rank);
    const player2Id = player(fp.player2Rank);
    if (!player1Id || !player2Id) continue;
    plan.forbiddenPair.push({ id: makeId(fp), tournamentId, player1Id, player2Id });
  }
  for (const p of asArray(data.prizeConfigs)) {
    plan.prizeConfig.push({ ...columns(p, PRIZE_CONFIG_BACKUP_FIELDS), id: makeId(p), tournamentId });
  }

  return plan;
}

/** The online game statuses whose clock runs (or would run on resume). */
const RUNNING_ONLINE_STATUSES: ReadonlySet<unknown> = new Set(["ACTIVE", "PAUSED"]);

/** A lineup's entries from the file: each `playerRank` back to the player's new id (team leagues, Phase 4). */
export function importLineupEntries(entries: unknown, player: (rank: unknown) => string | null | undefined): Row[] {
  if (!Array.isArray(entries)) return [];
  return entries
    .filter((e): e is Rec => e !== null && typeof e === "object" && !Array.isArray(e))
    .map(({ playerRank, ...rest }) => ({
      ...rest,
      playerId: playerRank === null || playerRank === undefined ? null : (player(playerRank) ?? null),
    }));
}

/**
 * A restored online game: one that was running (ACTIVE / PAUSED) when the
 * backup was taken comes back ABORTED, its clock stopped (`turnStartedAt`,
 * `deadlineAt` and a pending draw offer cleared) — a restore never
 * resurrects a running clock; the arbiter restarts the board. Every other
 * column (moves, clocks, result, `settledAt`) as the backup has it. Pure.
 */
export function restoredOnlineGameState(game: Row): Row {
  if (!RUNNING_ONLINE_STATUSES.has(game.status)) return game;
  return { ...game, status: "ABORTED", turnStartedAt: null, deadlineAt: null, drawOfferBy: null };
}

/**
 * `Round.koManualResolutions` with the winners written as ranks
 * (`winnerPlayerRank` / `winnerTeamRank`, see `exportResolutions`) pointed at
 * the restored rows. An entry whose winner was not restored is dropped; an
 * older backup's raw `winnerId` is kept as it was.
 */
function remapResolutions(
  raw: unknown,
  player: (rank: unknown) => string | undefined,
  team: (rank: unknown) => string | undefined,
): unknown {
  if (raw === null || raw === undefined) return PrismaNs.DbNull;
  if (!Array.isArray(raw)) return raw;
  const out: unknown[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== "object") {
      out.push(entry);
      continue;
    }
    const { winnerPlayerRank, winnerTeamRank, ...rest } = entry as Rec;
    if (winnerPlayerRank === undefined && winnerTeamRank === undefined) {
      out.push(entry);
      continue;
    }
    const winnerId = winnerPlayerRank !== undefined ? player(winnerPlayerRank) : team(winnerTeamRank);
    if (winnerId) out.push({ ...rest, winnerId });
  }
  return out;
}

/**
 * `Round.koManualResolutions` for the backup file: each `winnerId` written as
 * the winner's starting rank (a player, else a team); an id that names
 * neither stays as it is.
 */
export function exportResolutions(
  raw: unknown,
  playerIdToRank: ReadonlyMap<string, number>,
  teamIdToRank: ReadonlyMap<string, number>,
): unknown {
  if (!Array.isArray(raw)) return raw ?? null;
  return raw.map((entry) => {
    if (entry === null || typeof entry !== "object") return entry;
    const { winnerId, ...rest } = entry as Rec;
    if (typeof winnerId !== "string") return entry;
    const playerRank = playerIdToRank.get(winnerId);
    if (playerRank !== undefined) return { ...rest, winnerPlayerRank: playerRank };
    const teamRank = teamIdToRank.get(winnerId);
    if (teamRank !== undefined) return { ...rest, winnerTeamRank: teamRank };
    return entry;
  });
}

type CreateManyDelegate = { createMany(args: { data: Row[] }): Promise<unknown> };

/** The delegates `writeBackupRows` writes through (a transaction client). */
export type BackupRowWriter = Record<(typeof BACKUP_WRITE_ORDER)[number], CreateManyDelegate>;

/** Write a plan: one `createMany` (in chunks) per model, parents first. */
export async function writeBackupRows(tx: Prisma.TransactionClient | BackupRowWriter, plan: BackupRowPlan): Promise<void> {
  const delegates = tx as unknown as BackupRowWriter;
  for (const model of BACKUP_WRITE_ORDER) {
    const rows = plan[model];
    if (rows.length === 0) continue;
    await createManyInChunks((args) => delegates[model].createMany(args), rows);
  }
}

/**
 * The backup's claim codes that a player of another tournament holds — read
 * only for a restore onto the same tournament (elsewhere no claim code is
 * restored), after the target's own players were deleted.
 */
export async function heldClaimCodes(
  tx: { player: { findMany(args: { where: { claimCode: { in: string[] } }; select: { claimCode: true } }): Promise<{ claimCode: string | null }[]> } },
  data: Rec,
  sameTournament: boolean,
): Promise<Set<string>> {
  if (!sameTournament) return new Set();
  const codes = [
    ...new Set(
      asArray(data.players)
        .map((p) => p.claimCode)
        .filter((c): c is string => typeof c === "string"),
    ),
  ];
  if (codes.length === 0) return new Set();
  const held = await tx.player.findMany({ where: { claimCode: { in: codes } }, select: { claimCode: true } });
  return new Set(held.map((p) => p.claimCode).filter((c): c is string => c !== null));
}

/** A link to a row outside the tournament that no longer exists is left empty (`existing` absent: written as it is). */
function dropMissingLink(row: Row, field: string, existing: ReadonlySet<string> | undefined): void {
  if (typeof row[field] === "string" && existing && !existing.has(row[field] as string)) row[field] = null;
}

/**
 * The club venues among the backup's venue links (team matches, central
 * rounds) that exist — read only for a restore onto the same tournament
 * (elsewhere no link is restored).
 */
export async function existingVenueIds(
  tx: { clubVenue: { findMany(args: { where: { id: { in: string[] } }; select: { id: true } }): Promise<{ id: string }[]> } },
  data: Rec,
  sameTournament: boolean,
): Promise<Set<string>> {
  if (!sameTournament) return new Set();
  const ids = [
    ...new Set(
      [
        ...asArray(data.rounds).flatMap((r) => asArray(r.teamPairings).map((tp) => tp.venueId)),
        ...asArray(data.roundSchedules).map((s) => s.centralVenueId),
      ].filter((id): id is string => typeof id === "string"),
    ),
  ];
  if (ids.length === 0) return new Set();
  const venues = await tx.clubVenue.findMany({ where: { id: { in: ids } }, select: { id: true } });
  return new Set(venues.map((v) => v.id));
}

/**
 * The league clubs among the backup's club links (team clubs, match host
 * clubs) that exist — read only for a restore onto the same tournament
 * (elsewhere no link is restored).
 */
export async function existingLeagueClubIds(
  tx: { leagueClub: { findMany(args: { where: { id: { in: string[] } }; select: { id: true } }): Promise<{ id: string }[]> } },
  data: Rec,
  sameTournament: boolean,
): Promise<Set<string>> {
  if (!sameTournament) return new Set();
  const ids = [
    ...new Set(
      [
        ...asArray(data.teams).flatMap((t) => [t.leagueClubId, t.secondLeagueClubId]),
        ...asArray(data.rounds).flatMap((r) => asArray(r.teamPairings).map((tp) => tp.hostClubId)),
      ].filter((id): id is string => typeof id === "string"),
    ),
  ];
  if (ids.length === 0) return new Set();
  const clubs = await tx.leagueClub.findMany({ where: { id: { in: ids } }, select: { id: true } });
  return new Set(clubs.map((c) => c.id));
}

/**
 * The users among the backup's profile links that exist — read only for a
 * restore onto the same tournament (elsewhere no link is restored).
 */
export async function existingUserIds(
  tx: { user: { findMany(args: { where: { id: { in: string[] } }; select: { id: true } }): Promise<{ id: string }[]> } },
  data: Rec,
  sameTournament: boolean,
): Promise<Set<string>> {
  if (!sameTournament) return new Set();
  const ids = [
    ...new Set(
      [...asArray(data.players).map((p) => p.userId), ...asArray(data.registrations).map((r) => r.registeredByUserId)]

        .filter((id): id is string => typeof id === "string"),
    ),
  ];
  if (ids.length === 0) return new Set();
  const users = await tx.user.findMany({ where: { id: { in: ids } }, select: { id: true } });
  return new Set(users.map((u) => u.id));
}

/** Whether a backup's `version` ("1.1") is before `major.minor` (an unreadable one counts as before). */
export function isBeforeFormat(version: unknown, major: number, minor: number): boolean {
  const m = typeof version === "string" ? /^(\d+)\.(\d+)/.exec(version) : null;
  if (!m) return true;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a < major || (a === major && b < minor);
}

/**
 * A TEAM_BERLIN row's parameters from a backup before format 1.2, written
 * outside a league division: "every match" (`allMatches: true`) unless it
 * asked for the direct encounters (`directEncounterOnly: true`) — the rule of
 * the migration `20261221000000_league_wto_defaults`, step 4.
 */
export function legacyTeamBerlinParameters(parameters: unknown): unknown {
  // A plain JSON object only: `columns` turns a stored null into Prisma's DbNull sentinel (no parameters).
  const plain = parameters !== null && typeof parameters === "object" && Object.getPrototypeOf(parameters) === Object.prototype;
  const obj = plain ? (parameters as Record<string, unknown>) : {};
  if (obj.directEncounterOnly === true || obj.allMatches !== undefined) return parameters;
  return { ...obj, allMatches: true };
}
