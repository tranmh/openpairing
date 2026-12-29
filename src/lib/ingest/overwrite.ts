/**
 * The sink of a SwissChess `.SWT` overwrite of an existing tournament
 * (docs/plans/jonas-swt-overwrite-remarks-age-class.md, A3): the tournament
 * becomes the file's mirror in ONE transaction, or nothing changes.
 *
 * - `loadOverwriteCurrent` reads a tournament the way the planner
 *   (`overwrite-plan.ts`) sees it.
 * - `overwriteTournamentFromSwt` takes the tournament-wide locks of a restore
 *   (`lockTournamentWide`: rounds → players → stages and teams → the
 *   Tournament row, again when a round appeared while it waited), plans
 *   again from the rows it now holds, lets the caller decide on the plan
 *   (`confirm`: the route's acknowledgements; a refusal ends with
 *   `SwtOverwriteRefusedError`), then writes: every round deleted and
 *   written again from the file, matched players updated in the owned
 *   columns only (`OWNED_PLAYER_FIELDS`; account link, claim code, e-mail,
 *   consent, check-in, remarks stay), removed players deleted, added ones
 *   created, teams and rosters likewise, the implicit stage's rounds, status
 *   and slots, the Tournament row's rounds, status and provenance
 *   (`MANUAL_UPLOAD`, the file's hash, `lastSyncedAt`). The tournament's own
 *   settings (name, dates, tiebreaks, scoring, visibility, event) are never
 *   touched.
 *
 * The rows of the file's rounds and rosters come from the pure builders of
 * `overwrite-rows.ts`: a player or team of the file without a row throws
 * `SwtOverwriteMappingError` inside the transaction, so nothing is written
 * (never a dropped game or a game turned into a bye).
 *
 * Lib code: no `next/*`, no translation, no audit or backup of its own (the
 * route writes the audit entry through `beforeWrite`, inside the
 * transaction, and the safety backup before it calls this).
 */
import type { Prisma, PrismaClient, TournamentStatus } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { healStagesAfterRestore } from "@/lib/backup";
import { plannedRound, writePlannedRows } from "@/lib/pairing/round-generation/plan";
import { lockTournamentWide, rerunOnRoundSetChange, RERUN } from "@/lib/rounds/tournament-wide";
import { createManyInChunks, newRowId } from "@/lib/row-id";
import { stageStatusForTournamentStatus, stageSystemForTournamentType } from "@/lib/stages/mapping";
import { orderedFieldEntrantIds } from "@/lib/stages/roster";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { completedAtFor } from "@/lib/completion-clock";
import { isTeamSystem } from "@/lib/tournament-types";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { importPlayerData } from "./persist";
import { individualRoundRows, teamRosterRows, teamRoundRows } from "./overwrite-rows";
import {
  hasOwnPlayerData,
  OWN_DATA_COLUMN_DEFAULTS,
  OWN_DATA_RELATIONS,
  planSwtOverwrite,
  type OwnDataColumn,
  type OverwriteCurrent,
  type OverwriteIncoming,
  type OverwritePlan,
  type OverwriteRefusal,
  type OwnedPlayerValues,
} from "./overwrite-plan";

type Executor = Prisma.TransactionClient | PrismaClient;

export type AcceptedOverwritePlan = Extract<OverwritePlan, { ok: true }>;

/** The plan refused the file (inside the locks): nothing was written. */
export class SwtOverwriteRefusedError extends Error {
  constructor(readonly refusals: OverwriteRefusal[]) {
    super(`SWT overwrite refused: ${refusals.map((r) => `${r.code}/${r.variant}`).join(", ")}`);
    this.name = "SwtOverwriteRefusedError";
  }
}

/** The tournament settings the write needs beside the planner's view. */
export interface OverwriteSettings {
  boardCount: number;
  pointsForBye: number;
  rrHostPlayerId: string | null;
  /** Team leagues (final review M4): the matches' own facts, carried to the same pairing of the same round. */
  matchFacts?: CarriedMatchFacts[];
}

/** The own facts of one match (`TeamPairing`), keyed by round and the two teams. */
export interface CarriedMatchFacts {
  roundNumber: number;
  homeTeamId: string;
  awayTeamId: string | null;
  data: Pick<
    Prisma.TeamPairingUncheckedUpdateInput,
    | "scheduledAt"
    | "venueId"
    | "venueNumber"
    | "venueName"
    | "venueAddress"
    | "hostClubId"
    | "postponedFrom"
    | "clubRemark"
    | "directorRemark"
    | "factsChangedAt"
  >;
}

/** The match fact columns an update carries (final review M4). */
const MATCH_FACT_COLUMNS = {
  scheduledAt: true,
  venueId: true,
  venueNumber: true,
  venueName: true,
  venueAddress: true,
  hostClubId: true,
  postponedFrom: true,
  clubRemark: true,
  directorRemark: true,
  factsChangedAt: true,
} as const;

function hasOwnFacts(m: Record<keyof typeof MATCH_FACT_COLUMNS, unknown>): boolean {
  return Object.keys(MATCH_FACT_COLUMNS).some((k) => k !== "factsChangedAt" && m[k as keyof typeof MATCH_FACT_COLUMNS] !== null);
}

/**
 * Final review M4: after the update wrote the file's rounds, a match whose
 * round has the same two teams (home and away the same) gets its date,
 * venue, host club and remarks back. Returns the matches written.
 */
async function carryMatchFacts(tx: Prisma.TransactionClient, tournamentId: string, facts: readonly CarriedMatchFacts[]): Promise<number> {
  if (facts.length === 0) return 0;
  const matches = await tx.teamPairing.findMany({
    where: { round: { tournamentId } },
    select: { id: true, homeTeamId: true, awayTeamId: true, round: { select: { roundNumber: true } } },
  });
  const key = (round: number, home: string, away: string | null) => `${round}|${home}|${away ?? ""}`;
  const byKey = new Map(matches.map((m) => [key(m.round.roundNumber, m.homeTeamId, m.awayTeamId), m.id]));
  let carried = 0;
  for (const f of facts) {
    const id = byKey.get(key(f.roundNumber, f.homeTeamId, f.awayTeamId));
    if (!id) continue;
    await tx.teamPairing.update({ where: { id }, data: f.data });
    carried++;
  }
  return carried;
}

/**
 * The columns and child-row counts `hasOwnPlayerData` decides on: read with
 * the players (one query), reduced to `CurrentPlayer.ownData` at once, so no
 * value (the staff remark) travels further.
 */
const OWN_DATA_SELECT = Object.fromEntries(Object.keys(OWN_DATA_COLUMN_DEFAULTS).map((c) => [c, true])) as {
  [K in OwnDataColumn]: true;
};
const OWN_DATA_COUNT_SELECT = Object.fromEntries(OWN_DATA_RELATIONS.map((r) => [r, true])) as {
  [K in (typeof OWN_DATA_RELATIONS)[number]]: true;
};

/** A tournament as the planner sees it, or null when it does not exist. */
export async function loadOverwriteCurrent(
  client: Executor,
  tournamentId: string,
): Promise<{ current: OverwriteCurrent; settings: OverwriteSettings } | null> {
  const t = await client.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      type: true,
      status: true,
      rounds: true,
      boardCount: true,
      pointsForBye: true,
      rrHostPlayerId: true,
      externalSource: true,
      stages: { select: { isPlayoff: true, pairingSystem: true } },
    },
  });
  if (!t) return null;
  const team = isTeamSystem(t.type);
  const [players, teams, rounds] = await Promise.all([
    client.player.findMany({
      where: { tournamentId },
      orderBy: [{ startingRank: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        fideId: true,
        pkz: true,
        nationalId: true,
        birthDate: true,
        club: true,
        ratingNational: true,
        ratingInternational: true,
        federation: true,
        sex: true,
        startingRank: true,
        active: true,
        userId: true,
        registration: { select: { id: true } },
        checkIn: { select: { id: true } },
        ...OWN_DATA_SELECT,
        _count: { select: OWN_DATA_COUNT_SELECT },
      },
    }),
    team
      ? client.team.findMany({
          where: { tournamentId },
          orderBy: [{ startingRank: "asc" }, { id: "asc" }],
          select: {
            id: true,
            name: true,
            shortName: true,
            startingRank: true,
            members: { orderBy: { boardNumber: "asc" }, select: { playerId: true } },
            leagueClubId: true,
            _count: { select: { officials: true } },
          },
        })
      : Promise.resolve([]),
    client.round.findMany({
      where: { tournamentId },
      orderBy: { roundNumber: "asc" },
      select: {
        roundNumber: true,
        status: true,
        pairings: {
          orderBy: { boardNumber: "asc" },
          select: { boardNumber: true, whitePlayerId: true, blackPlayerId: true, result: true },
        },
        teamPairings: {
          orderBy: TEAM_MATCH_ORDER,
          select: {
            homeTeamId: true,
            awayTeamId: true,
            ...MATCH_FACT_COLUMNS,
            reportStatus: true,
            _count: { select: { lineups: true, postponementRequests: true } },
            boardPairings: {
              orderBy: { boardNumber: "asc" },
              select: { boardNumber: true, whitePlayerId: true, blackPlayerId: true, result: true, whiteIsHome: true },
            },
          },
        },
      },
    }),
  ]);
  const stageSystem = stageSystemForTournamentType(t.type);
  // Team leagues (final review M4): what the update would delete or carry.
  const allMatches = rounds.flatMap((r) => r.teamPairings.map((m) => ({ ...m, roundNumber: r.roundNumber })));
  const matchFacts: CarriedMatchFacts[] = allMatches
    .filter((m) => hasOwnFacts(m))
    .map((m) => {
      const data = Object.fromEntries(Object.keys(MATCH_FACT_COLUMNS).map((k) => [k, m[k as keyof typeof MATCH_FACT_COLUMNS]])) as CarriedMatchFacts["data"];
      return { roundNumber: m.roundNumber, homeTeamId: m.homeTeamId, awayTeamId: m.awayTeamId, data };
    });
  const leagueData = {
    matchFacts: matchFacts.length,
    lineups: allMatches.reduce((n, m) => n + m._count.lineups, 0),
    reports: allMatches.filter((m) => m.reportStatus !== "OPEN").length,
    postponements: allMatches.reduce((n, m) => n + m._count.postponementRequests, 0),
    linkedTeamIds: teams.filter((x) => x.leagueClubId !== null || x._count.officials > 0).map((x) => x.id),
  };
  const hasLeagueData = leagueData.matchFacts + leagueData.lineups + leagueData.reports + leagueData.postponements + leagueData.linkedTeamIds.length > 0;
  return {
    current: {
      tournament: {
        type: t.type,
        status: t.status,
        rounds: t.rounds,
        boardCount: team ? t.boardCount : null,
        externalSource: t.externalSource,
        stages: {
          count: t.stages.length,
          playoff: t.stages.some((s) => s.isPlayoff),
          systemMatchesType: t.stages.every((s) => s.pairingSystem === stageSystem),
        },
      },
      players: players.map((p) => ({
        id: p.id,
        name: p.name,
        fideId: p.fideId,
        pkz: p.pkz,
        nationalId: p.nationalId,
        birthDate: p.birthDate ? p.birthDate.toISOString().slice(0, 10) : null,
        club: p.club,
        ratingNational: p.ratingNational,
        ratingInternational: p.ratingInternational,
        federation: p.federation,
        sex: p.sex,
        startingRank: p.startingRank,
        active: p.active,
        linked: { user: p.userId !== null, registration: p.registration !== null, checkIn: p.checkIn !== null },
        ownData: hasOwnPlayerData(p),
      })),
      teams: teams.map((x) => ({
        id: x.id,
        name: x.name,
        shortName: x.shortName,
        startingRank: x.startingRank,
        memberIds: x.members.map((m) => m.playerId),
      })),
      ...(hasLeagueData ? { league: leagueData } : {}),
      rounds: rounds.map((r) => ({
        roundNumber: r.roundNumber,
        status: r.status,
        pairings: r.pairings.map((p) => ({
          board: p.boardNumber,
          white: p.whitePlayerId,
          black: p.blackPlayerId,
          result: p.result,
        })),
        matches: r.teamPairings.map((m) => ({
          home: m.homeTeamId,
          away: m.awayTeamId,
          boards: m.boardPairings.map((b) => ({
            board: b.boardNumber,
            white: b.whitePlayerId,
            black: b.blackPlayerId,
            result: b.result,
            whiteIsHome: b.whiteIsHome,
          })),
        })),
      })),
    },
    settings: { boardCount: t.boardCount ?? 1, pointsForBye: t.pointsForBye, rrHostPlayerId: t.rrHostPlayerId, matchFacts },
  };
}

export interface OverwriteOptions {
  /** sha256 of the uploaded bytes (`sha256Bytes`), stored as `sourceContentHash`. */
  sourceContentHash: string;
  /**
   * Decides on the plan made inside the locks: throw to end the transaction
   * without a write (the route's `blocked()` for a confirmation not
   * acknowledged). Not called for an unchanged plan.
   */
  confirm: (plan: AcceptedOverwritePlan) => void | Promise<void>;
  /** Runs inside the transaction before the first write (the audit entries). */
  beforeWrite?: (tx: Prisma.TransactionClient, plan: AcceptedOverwritePlan) => Promise<void>;
  /**
   * Test seam: runs inside the transaction after every write, before the
   * commit (a throw here proves the rollback). Never set in production.
   */
  afterWrite?: (tx: Prisma.TransactionClient) => Promise<void>;
  client?: PrismaClient;
}

export interface OverwriteResult {
  plan: AcceptedOverwritePlan;
  /** Nothing differed: nothing was written. */
  unchanged: boolean;
  status: TournamentStatus;
}

/** A matched player's update: the owned columns that change, as Prisma data. */
function playerUpdateData(data: Partial<OwnedPlayerValues>): Prisma.PlayerUpdateInput {
  const out: Record<string, unknown> = { ...data };
  if ("birthDate" in data) out.birthDate = data.birthDate ? new Date(String(data.birthDate)) : null;
  return out as Prisma.PlayerUpdateInput;
}

/**
 * Overwrite tournament `tournamentId` with the file (`incoming`). Throws
 * `SwtOverwriteRefusedError` when the plan inside the locks refuses,
 * `SwtOverwriteMappingError` when a reference of the file has no row (an
 * internal inconsistency), and whatever `confirm` throws; in every case
 * nothing is written.
 */
export async function overwriteTournamentFromSwt(
  tournamentId: string,
  incoming: OverwriteIncoming,
  options: OverwriteOptions,
): Promise<OverwriteResult> {
  const client = options.client ?? defaultDb;
  const outcome = await rerunOnRoundSetChange((finalAttempt) =>
    client.$transaction(async (tx) => {
      // The lock order of a restore (src/lib/rounds/tournament-wide.ts):
      // rounds, every player and every Stage and Team row FOR UPDATE (rounds
      // and some players and teams are deleted), the Tournament row, the
      // round set re-read. Nothing is written before the check.
      const lock = await lockTournamentWide(tx, tournamentId, {
        players: { mode: "delete", playerId: null },
        stagesAndTeams: true,
      });
      if (lock.roundsChanged && !finalAttempt) return RERUN;

      const loaded = await loadOverwriteCurrent(tx, tournamentId);
      if (!loaded) throw new SwtOverwriteRefusedError([]);
      const { current, settings } = loaded;
      const plan = planSwtOverwrite(current, incoming);
      if (!plan.ok) throw new SwtOverwriteRefusedError(plan.refusals);
      if (plan.report.unchanged) {
        return { plan, unchanged: true, status: current.tournament.status, stageless: false, type: current.tournament.type };
      }
      await options.confirm(plan);
      await options.beforeWrite?.(tx, plan);

      const w = plan.write;
      const team = incoming.kind === "team";

      // 1. Every round (their games, team matches, boards, broadcast games
      //    and exclusions cascade). Team matches reference teams (RESTRICT):
      //    rounds go before any team.
      await tx.round.deleteMany({ where: { tournamentId } });

      // 2. Players: removed, updated, created.
      if (w.removedPlayerIds.length > 0) {
        await tx.player.deleteMany({ where: { tournamentId, id: { in: w.removedPlayerIds } } });
      }
      for (const u of w.updates) {
        await tx.player.update({ where: { id: u.id }, data: playerUpdateData(u.data) });
      }
      const playerId = new Map<number, string>(w.playerMap);
      const byPn = new Map(incoming.input.players.map((p) => [p.pairingNumber, p]));
      const creates = w.creates.map((pn) => {
        const id = newRowId();
        playerId.set(pn, id);
        return { id, ...importPlayerData(byPn.get(pn)!), tournamentId };
      });
      await createManyInChunks((args) => tx.player.createMany(args), creates);
      if (settings.rrHostPlayerId && w.removedPlayerIds.includes(settings.rrHostPlayerId)) {
        await tx.tournament.update({ where: { id: tournamentId }, data: { rrHostPlayerId: null } });
      }

      // 3. Teams and rosters (team files).
      const teamId = new Map<number, string>(w.teamMap);
      const memberIds = new Map<number, Set<string>>();
      if (team) {
        if (w.removedTeamIds.length > 0) {
          await tx.team.deleteMany({ where: { tournamentId, id: { in: w.removedTeamIds } } });
        }
        for (const u of w.teamUpdates) {
          await tx.team.update({ where: { id: u.id }, data: { name: u.name, startingRank: u.startingRank } });
        }
        const teamRows: Prisma.TeamCreateManyInput[] = [];
        const byRank = new Map(incoming.input.teams.map((t) => [t.startingRank, t]));
        for (const rank of w.teamCreates) {
          const id = newRowId();
          teamId.set(rank, id);
          teamRows.push({ id, name: byRank.get(rank)!.name, startingRank: rank, tournamentId });
        }
        await createManyInChunks((args) => tx.team.createMany(args), teamRows);
        await tx.teamMember.deleteMany({ where: { team: { tournamentId } } });
        const members: Prisma.TeamMemberCreateManyInput[] = [];
        for (const roster of teamRosterRows(incoming.input.teams, playerId, teamId)) {
          memberIds.set(roster.teamRank, new Set(roster.playerIds));
          roster.playerIds.forEach((pid, i) => members.push({ teamId: roster.teamId, playerId: pid, boardNumber: i + 1 }));
        }
        await createManyInChunks((args) => tx.teamMember.createMany(args), members);
      }

      // 4. The implicit stage (one at most, the planner refuses more): its
      //    rounds, status and slots follow the file. Without a stage the
      //    rounds stay stage-less and the self-heal after the commit creates it.
      const stage = await tx.stage.findFirst({ where: { tournamentId }, select: { id: true } });
      if (stage) {
        await tx.stageSlot.deleteMany({ where: { stageId: stage.id } });
        const entrants = await orderedFieldEntrantIds(tx, tournamentId, team);
        await createManyInChunks(
          (args) => tx.stageSlot.createMany(args),
          entrants.map((entrantId, i) => ({
            stageId: stage.id,
            seed: i + 1,
            ...(team ? { teamId: entrantId } : { playerId: entrantId }),
          })),
        );
        await tx.stage.update({
          where: { id: stage.id },
          data: { rounds: w.rounds, status: stageStatusForTournamentStatus(w.status) },
        });
      }

      // 5. The rounds of the file.
      //    Built (and checked) before the first round row is written.
      if (incoming.kind === "individual") {
        const built = individualRoundRows(incoming.input.rounds, playerId);
        const roundRows = built.map((r) => ({
          id: newRowId(),
          roundNumber: r.roundNumber,
          status: r.status,
          tournamentId,
          stageId: stage?.id ?? null,
        }));
        await createManyInChunks((args) => tx.round.createMany(args), roundRows);
        const pairings: Prisma.PairingCreateManyInput[] = built.flatMap((r, i) =>
          r.pairings.map((p) => ({ ...p, roundId: roundRows[i].id })),
        );
        await createManyInChunks((args) => tx.pairing.createMany(args), pairings);
      } else {
        const built = teamRoundRows(incoming.input.rounds, playerId, teamId, memberIds, settings);
        for (const r of built) {
          const roundId = newRowId();
          await tx.round.create({
            data: {
              id: roundId,
              roundNumber: r.roundNumber,
              status: r.status,
              tournamentId,
              stageId: stage?.id ?? null,
            },
          });
          await writePlannedRows(tx, roundId, plannedRound(r.roundNumber, {}, [], r.matches));
        }
        // Team leagues (final review M4): dates, venues and remarks of a
        // match the file pairs again (confirmed: SWT_OVERWRITE_LEAGUE_DATA).
        await carryMatchFacts(tx, tournamentId, settings.matchFacts ?? []);
      }

      // 6. The Tournament row: rounds, status, provenance. `externalRef`
      //    stays null: the feed sync never looks a MANUAL_UPLOAD row up.
      await tx.tournament.update({
        where: { id: tournamentId },
        data: {
          rounds: w.rounds,
          status: w.status,
          // An SWT update is an import: no completion clock (final review, finding 3).
          ...completedAtFor(w.status, { imported: true }),
          externalSource: "MANUAL_UPLOAD",
          sourceContentHash: options.sourceContentHash,
          lastSyncedAt: new Date(),
        },
      });

      await options.afterWrite?.(tx);
      return { plan, unchanged: false, status: w.status, stageless: stage === null, type: current.tournament.type };
    }, TOURNAMENT_WRITE_TX),
  );

  if (!outcome.unchanged) {
    // Best-effort from here: the overwrite has committed.
    // An SWT update is an import: no completion clock, no completion hook.
    const status = await syncTournamentStatus(tournamentId, client, { imported: true }).catch((e) => {
      console.warn("syncTournamentStatus failed after SWT overwrite:", e);
      return null;
    });
    if (outcome.stageless) {
      await healStagesAfterRestore({
        id: tournamentId,
        type: outcome.type,
        status: status ?? outcome.status,
        rounds: outcome.plan.write.rounds,
      });
    }
    return { plan: outcome.plan, unchanged: false, status: status ?? outcome.status };
  }
  return { plan: outcome.plan, unchanged: true, status: outcome.status };
}
