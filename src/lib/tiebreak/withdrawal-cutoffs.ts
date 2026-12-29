// src/lib/tiebreak/withdrawal-cutoffs.ts
//
// Reads what `unplayedCreditCutoffs` / `teamUnplayedCreditCutoffs`
// (withdrawal.ts) need: the withdrawn players' (teams') rows in every
// completed round of the tournament. Shared by the standings calculators and
// the progress tables, individual and team, so a table folded "after round N"
// or for one stage credits a withdrawn entrant exactly what the full table
// credits them for those rounds.
import { playedRoundsOf, tableRuleOf } from "@/lib/league/played-matches";
import { tableRoundsWhere } from "@/lib/league/played-matches-load";
import { db } from "@/lib/db";
import {
  creditCutoffsMatter,
  isScheduledRound,
  type ScheduleTournament,
  teamCreditCutoffsMatter,
  teamUnplayedCreditCutoffs,
  unplayedCreditCutoffs,
  type CreditRound,
  type TeamCreditRound,
} from "./withdrawal";

/**
 * The relations `isScheduledRound` reads; spread into a round query's
 * `include` (it holds the scalars): the stage's system, and the round's rows
 * NOT placed by hand — none means the round was made by hand (the deletion
 * policy's `handMade`, rounds/delete-round.ts).
 */
export const SCHEDULED_ROUND_INCLUDE = {
  stage: { select: { pairingSystem: true } },
  _count: { select: { pairings: { where: { isManual: false } }, teamPairings: { where: { isManual: false } } } },
} as const;

/** The round columns `isScheduledRound` reads; spread into a round query's `select`. */
export const SCHEDULED_ROUND_SELECT = {
  pairingSystem: true,
  wamPhase: true,
  ...SCHEDULED_ROUND_INCLUDE,
} as const;

interface RoundSystem {
  roundNumber: number;
  pairingSystem?: string | null;
  wamPhase?: string | null;
  stage?: { pairingSystem: string } | null;
  /** Rows not placed by hand (`SCHEDULED_ROUND_INCLUDE`); absent = not read, the round counts as generated. */
  _count?: { pairings: number; teamPairings: number };
}

interface RoundWithSystem extends RoundSystem {
  pairings: CreditRound["pairings"];
}

interface TeamRoundWithSystem extends RoundSystem {
  teamPairings: TeamCreditRound["teamPairings"];
}

/** Whether a loaded round is part of a schedule written in one go (`isScheduledRound`). */
export function isScheduledLoadedRound(round: RoundSystem, tournament: ScheduleTournament): boolean {
  const count = round._count;
  return isScheduledRound(
    {
      pairingSystem: round.pairingSystem,
      wamPhase: round.wamPhase,
      stagePairingSystem: round.stage?.pairingSystem,
      handMade: count !== undefined && count.pairings === 0 && count.teamPairings === 0,
    },
    tournament,
  );
}

/** A loaded round as a `CreditRound`. */
export function toCreditRound(round: RoundWithSystem, tournament: ScheduleTournament): CreditRound {
  return { roundNumber: round.roundNumber, scheduled: isScheduledLoadedRound(round, tournament), pairings: round.pairings };
}

/** A loaded team round as a `TeamCreditRound`. */
export function toTeamCreditRound(round: TeamRoundWithSystem, tournament: ScheduleTournament): TeamCreditRound {
  return {
    roundNumber: round.roundNumber,
    scheduled: isScheduledLoadedRound(round, tournament),
    teamPairings: round.teamPairings,
  };
}

interface ResolveArgs<R> {
  tournamentId: string;
  /** The tournament's type and round-robin mode (`isScheduledRound`). */
  tournament: ScheduleTournament;
  withdrawnIds: ReadonlySet<string>;
  folded: readonly R[];
  foldedIsAll: boolean;
  /**
   * Stored withdrawal rounds (`Team.withdrawnAfterRound`, Phase 2b, finding
   * P7): the round a withdrawn entrant's results stand up to, set when it was
   * withdrawn. Wins over the inference from its last appearance; an entrant
   * without one keeps the inferred cutoff (rows from before the column).
   */
  stored?: ReadonlyMap<string, number>;
}

/**
 * The decision both kinds share: only when the cutoffs can change a total
 * and the folded rounds are a subset is anything read (`loadAll`).
 */
async function resolveCutoffs<R>(
  args: ResolveArgs<R>,
  rule: {
    matter: (ids: ReadonlySet<string>, rounds: readonly R[]) => boolean;
    cutoffs: (ids: Iterable<string>, rounds: readonly R[]) => Map<string, number>;
    loadAll: (ids: string[]) => Promise<R[]>;
  },
): Promise<Map<string, number>> {
  const { withdrawnIds, folded, foldedIsAll } = args;
  const inferred =
    foldedIsAll || !rule.matter(withdrawnIds, folded)
      ? rule.cutoffs(withdrawnIds, folded)
      : rule.cutoffs(withdrawnIds, await rule.loadAll([...withdrawnIds]));
  return withStoredCutoffs(inferred, withdrawnIds, args.stored);
}

/**
 * The inferred cutoffs with the stored withdrawal rounds in their place
 * (`ResolveArgs.stored`; only for entrants still withdrawn). Pure.
 */
export function withStoredCutoffs(
  inferred: Map<string, number>,
  withdrawnIds: ReadonlySet<string>,
  stored: ReadonlyMap<string, number> | undefined,
): Map<string, number> {
  if (!stored || stored.size === 0) return inferred;
  const out = new Map(inferred);
  for (const [id, round] of stored) if (withdrawnIds.has(id)) out.set(id, round);
  return out;
}

/** The stored withdrawal rounds of loaded teams (`Team.withdrawnAfterRound` of the withdrawn ones). */
export function storedTeamWithdrawals(
  teams: readonly { id: string; active: boolean; withdrawnAfterRound?: number | null }[] | undefined,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of teams ?? []) {
    if (t.active === false && typeof t.withdrawnAfterRound === "number") out.set(t.id, t.withdrawnAfterRound);
  }
  return out;
}

/**
 * The credit cutoffs of the withdrawn players. `folded` are the rounds the
 * caller folds; `foldedIsAll` says they are every completed round of the
 * tournament. Only when the cutoffs can change a total (`creditCutoffsMatter`)
 * and the folded rounds are a subset is anything read — the rows of the
 * withdrawn players in every completed round.
 */
export async function resolveCreditCutoffs(args: ResolveArgs<CreditRound>): Promise<Map<string, number>> {
  const { tournamentId, tournament } = args;
  return resolveCutoffs(args, {
    matter: creditCutoffsMatter,
    cutoffs: unplayedCreditCutoffs,
    loadAll: async (ids) => {
      const rounds = await db.round.findMany({
        where: { tournamentId, status: "COMPLETED" },
        orderBy: { roundNumber: "asc" },
        select: {
          roundNumber: true,
          ...SCHEDULED_ROUND_SELECT,
          pairings: {
            where: { OR: [{ whitePlayerId: { in: ids } }, { blackPlayerId: { in: ids } }] },
            select: { whitePlayerId: true, blackPlayerId: true, result: true },
          },
        },
      });
      return rounds.map((round) => toCreditRound(round, tournament));
    },
  });
}

/**
 * The columns the team rule reads (`teamAppeared`): the boards, and whether a
 * withdrawal scored the match (league WTO port, phase 5: a boardless match
 * scored by rule shows only the side awarded the points there). Spread into a
 * team pairing's `select`.
 */
export const TEAM_CREDIT_BOARD_SELECT = {
  boardPairings: { select: { result: true, blackPlayerId: true, whiteIsHome: true } },
  withdrawalForfeit: true,
} as const;

/**
 * The credit cutoffs of the withdrawn teams: `resolveCreditCutoffs` for team
 * rounds — the withdrawn teams' matches (with their boards' results) in every
 * completed round when the folded ones are a subset and the cutoffs matter.
 */
export async function resolveTeamCreditCutoffs(
  args: ResolveArgs<TeamCreditRound> & {
    /**
     * The tournament's event (`Tournament.event.kind`): a division of a league
     * season reads the table rounds of the played-matches rule; absent = not a
     * league (completed rounds only).
     */
    tournament: ScheduleTournament & { event?: { kind?: string | null } | null };
  },
): Promise<Map<string, number>> {
  const { tournamentId, tournament } = args;
  return resolveCutoffs(args, {
    matter: teamCreditCutoffsMatter,
    cutoffs: teamUnplayedCreditCutoffs,
    loadAll: async (ids) => {
      // Every round the table counts, as the folded rounds were read (a league
      // round robin's decided matches of rounds not completed too; Phase 3
      // review finding 3) — not the completed rounds only.
      const rule = tableRuleOf(tournament);
      // The match report's status (Phase 5 review M6): `playedRoundsOf`
      // decides on it — selected where the rule reads it (a league season).
      const reportSelect = rule.league ? { reportStatus: true } : {};
      const rounds = await db.round.findMany({
        where: tableRoundsWhere(tournamentId, rule),
        orderBy: { roundNumber: "asc" },
        select: {
          roundNumber: true,
          status: true,
          ...SCHEDULED_ROUND_SELECT,
          teamPairings: {
            where: { OR: [{ homeTeamId: { in: ids } }, { awayTeamId: { in: ids } }] },
            select: { homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true, ...TEAM_CREDIT_BOARD_SELECT, ...reportSelect },
          },
        },
      });
      return playedRoundsOf(rounds, rule).map((round) => toTeamCreditRound(round, tournament));
    },
  });
}
