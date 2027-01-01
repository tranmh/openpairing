/**
 * The ranking the prize list awards from (final review finding 17 of
 * docs/plans/arbiter-flexibility.md).
 *
 * - A tournament whose rounds all belong to one stage: the whole tournament's
 *   standings, exactly as before (no stage query, same calls in the same
 *   order). A single-stage KNOCKOUT / KNOCKOUT_TEAM awards by its bracket
 *   (follow-up F-B6, `bracket-ranks.ts`): the champion takes the first prize
 *   even with fewer points than the runner-up. A team tournament (SWISS_TEAM,
 *   RR_TEAM, KNOCKOUT_TEAM) awards its teams from the team standings.
 * - A pipeline whose last stage is decided: the combined final ranking
 *   (`loadFinalRanking`, src/lib/stages/final-ranking.ts) — the bracket winner
 *   of a Swiss → knockout pipeline takes the first prize, not the qualifier
 *   winner; players cut earlier rank below everybody who advanced.
 * - A pipeline still being played: the table of the current score stage (the
 *   latest one with a completed round, scoped like the stage reports in
 *   ./stage-scopes.ts), marked preliminary. A running bracket has no table to
 *   award from, so the qualifier's table stands until it is decided.
 * - A pipeline whose current score stage is GROUPED (open issues A12; e.g.
 *   GROUPS_TO_KO in its group phase, all rounds still in stage 0): no prize is
 *   awarded. Prizes go by overall place, and groups that never played each
 *   other have no overall places — "1st" exists once per group. The list shows
 *   each group's preliminary ranking (`groups`, `StageGroup.index` order, the
 *   groups the other reports print) without amounts, and the note says the
 *   prizes follow the final ranking once the last stage is decided. Category
 *   prizes follow the same rule (none is awarded from groups).
 * - A grouped stage can also be a WAM stage (final review, finding 2): its
 *   groups are the `Player.group` labels (two or more), ranked by the WAM
 *   group tables. Stage 0 of a WAM → knockout pipeline awards nothing until
 *   the bracket is decided (`preliminaryGrouped`), a plain WAM is a grouped
 *   last stage (`grouped`, below).
 * - A ranking that comes from a grouped LAST stage — a pipeline ending in a
 *   grouped round robin (SWISS → grouped ROUND_ROBIN), or a single-stage
 *   round robin or WAM played in groups (review findings 2 and 3 of A12): no later
 *   stage ever decides between the groups, so no place prize is awarded
 *   automatically, also after completion (`loadFinalRanking` would interleave
 *   the groups by in-group rank). The list shows each group's ranking
 *   (preliminary, then final) and the note says the organiser assigns the
 *   prizes. GROUPS_TO_KO is not affected: its knockout decides, and once it
 *   is decided the final ranking awards as for any pipeline.
 *
 * Category prizes (D6.3, `CategoryConfig.prizeAmounts`) are awarded from the
 * same ranking, never split, to the players the category takes
 * (`playerMatchesCategory`, the standings' category filter), with the
 * tournament's double-prize rule (`awardPrizes`, src/lib/prizes/calculator.ts).
 * They are for individual players: a ranking of teams (SWISS_TEAM, RR_TEAM,
 * KNOCKOUT_TEAM, a team pipeline) awards none — teams have no birth date,
 * rating or sex for a category, and board prizes are a different prize — and
 * the list says so (`categoryNotAwarded: "team"`).
 *
 * The prize list is print-only (no Excel builder); its print view, single and
 * bulk, reads this loader.
 */
import { loadLeagueTableNotes } from "@/lib/league/penalties";
import type { LeagueTableNote } from "@/lib/league/table-notes";
import { db } from "@/lib/db";
import type { SortingDisplay } from "@/generated/prisma/client";
import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { loadFinalRanking, type FinalRanking } from "@/lib/stages/final-ranking";
import {
  awardPrizes,
  type CategoryPrizeInput,
  type DoublePrizes,
  type PrizeRounding,
  type SplitMethod,
} from "@/lib/prizes/calculator";
import { playerMatchesCategory } from "@/lib/category/predicate";
import { loadCategoryPlayerMap } from "@/lib/category/load-filter";
import { getPlayerRating } from "@/lib/pairing/converter";
import { loadBracketRanks, rankRowsByBracket } from "@/lib/standings/bracket-ranks";
import { isBracketSystem, canHaveStageGroups, isSystem, isTeamSystem } from "@/lib/tournament-types";
import { loadWamGroupScopes } from "@/lib/wam/group-scopes";
import { loadGroupStandings } from "./group-standings";
import {
  loadReportScoreStages,
  mayBeGroupedStage,
  reportHeaderForStage,
  spansSeveralStages,
  type ReportScoreStage,
  type ReportStageRound,
} from "./stage-scopes";
import type { ReportTournamentInfo } from "./types";

/** One awarded prize. */
export interface PrizeListRow {
  place: number;
  /** The player's or (team pipeline) the team's name. */
  name: string;
  /** 0 when unknown (a team, or no rating): printed as a dash. */
  rating: number;
  /** Null when the ranking has no score (a place decided in a bracket). */
  score: number | null;
  amount: number;
  currency: string;
}

/**
 * One category prize (D6.3). `name` null: no eligible player was left for it
 * (nobody in the category, or everybody in it holds a higher prize).
 */
export interface PrizeListCategoryRow {
  categoryId: string;
  categoryName: string;
  /** 1 = the category's first prize. */
  place: number;
  name: string | null;
  /** The player's place in the ranking the prizes follow; null when unawarded. */
  rank: number | null;
  rating: number;
  score: number | null;
  amount: number;
  currency: string;
}

/** Which ranking the prizes follow; the view words it as a note. */
export type PrizeListBasis =
  | { kind: "tournament" }
  | { kind: "final"; stageCount: number }
  | { kind: "preliminary"; stageName: string | null; finalStageName: string }
  /** The current stage is grouped: per-group rankings, no prize awarded. */
  | { kind: "preliminaryGrouped"; stageName: string; finalStageName: string }
  /**
   * The ranking comes from a grouped LAST stage (no later stage decides
   * between the groups): per-group rankings, no place prize awarded
   * automatically — `decided` once that stage is COMPLETED.
   */
  | { kind: "grouped"; decided: boolean };

/** One row of a group's preliminary ranking (no prize: see the module comment). */
export interface PrizeListGroupRow {
  rank: number;
  name: string;
  /** 0 when unknown: printed as a dash. */
  rating: number;
  score: number;
}

/** One group of a grouped current stage, `StageGroup.index` order. */
export interface PrizeListGroup {
  id: string;
  label: string;
  rows: PrizeListGroupRow[];
}

export interface PrizeList {
  basis: PrizeListBasis;
  header: ReportTournamentInfo;
  /** The awarded prizes; empty for a grouped current stage. */
  entries: PrizeListRow[];
  /** Basis `preliminaryGrouped` / `grouped` only: each group's ranking. */
  groups?: PrizeListGroup[];
  /** The category prizes, category order then place (D6.3). */
  categoryEntries: PrizeListCategoryRow[];
  /**
   * Category prizes are configured but none is awarded: the ranking is of
   * teams, or the stage is played in groups (no overall ranking).
   */
  categoryNotAwarded?: "team" | "grouped";
  /**
   * A league division's footnotes (`loadLeagueTableNotes`, Phase 2b review
   * finding 12): the deductions in the team ranking the prizes follow — the
   * same table the standings show (`isFinalTable`).
   */
  leagueNotes?: LeagueTableNote[];
}

/** The prize settings of the tournament (the `Tournament.prize*` columns). */
interface PrizeSettings {
  splitMethod: string;
  currency: string;
  doublePrizes: DoublePrizes;
  rounding: PrizeRounding;
}

/** A category with prizes, as the loader reads it. */
interface PrizeCategory {
  id: string;
  name: string;
  type: "AGE" | "AGE_MIN" | "RATING" | "GRADE";
  maxValue: number;
  minValue: number | null;
  genderFilter: string | null;
  prizeAmounts: number[];
}

interface AwardContext {
  tournamentId: string;
  settings: PrizeSettings;
  prizes: readonly { place: number; amount: number }[];
  categories: readonly PrizeCategory[];
}

interface Ranked {
  id: string;
  rank: number;
  name: string;
  rating: number;
  score: number | null;
  /**
   * Final ranking only: the exit stage. Players share prizes on equal points
   * only within one stage (points of different stages are not comparable).
   */
  tieGroup?: string;
}

async function award(
  ranked: readonly Ranked[],
  ctx: AwardContext,
  kind: "player" | "team",
): Promise<{ entries: PrizeListRow[]; categoryEntries: PrizeListCategoryRow[]; categoryNotAwarded?: "team" }> {
  const { settings } = ctx;
  const categories = kind === "player" ? ctx.categories : [];
  let categoryInputs: CategoryPrizeInput[] = [];
  if (categories.length > 0) {
    const tournament = await db.tournament.findUnique({
      where: { id: ctx.tournamentId },
      select: { sortingDisplay: true },
    });
    const players = await loadCategoryPlayerMap(ctx.tournamentId, tournament?.sortingDisplay ?? "NAT_THEN_INT_RATING");
    categoryInputs = categories.map((c) => ({
      categoryId: c.id,
      amounts: c.prizeAmounts,
      eligible: new Set(
        ranked
          .filter((r) => {
            const info = players.get(r.id);
            return (
              info !== undefined &&
              playerMatchesCategory(info, {
                type: c.type,
                maxValue: c.maxValue,
                minValue: c.minValue,
                genderFilter: c.genderFilter === "F" || c.genderFilter === "M" ? c.genderFilter : null,
              })
            );
          })
          .map((r) => r.id),
      ),
    }));
  }
  const results = awardPrizes(
    ranked.map((r) => ({ playerId: r.id, rank: r.rank, score: r.score, tieGroup: r.tieGroup })),
    ctx.prizes.map((p) => ({ place: p.place, amount: p.amount })),
    settings.splitMethod as SplitMethod,
    categoryInputs,
    { doublePrizes: settings.doublePrizes, rounding: settings.rounding },
  );
  const byId = new Map(ranked.map((r) => [r.id, r]));
  const entries = results.main.map((result) => {
    const row = byId.get(result.playerId);
    return {
      place: result.place,
      name: row?.name ?? "Unknown",
      rating: row?.rating ?? 0,
      score: row ? row.score : 0,
      amount: result.amount,
      currency: settings.currency,
    };
  });
  const nameOf = new Map(categories.map((c) => [c.id, c.name]));
  const categoryEntries = results.category.map((result) => {
    const row = result.playerId ? byId.get(result.playerId) : undefined;
    return {
      categoryId: result.categoryId,
      categoryName: nameOf.get(result.categoryId) ?? "",
      place: result.place,
      name: row?.name ?? null,
      rank: row?.rank ?? null,
      rating: row?.rating ?? 0,
      score: row ? row.score : null,
      amount: result.amount,
      currency: settings.currency,
    };
  });
  const categoryNotAwarded = kind === "team" && ctx.categories.length > 0 ? ("team" as const) : undefined;
  return { entries, categoryEntries, ...(categoryNotAwarded ? { categoryNotAwarded } : {}) };
}

/** The final ranking's entrants with their names and ratings. */
async function rankFinal(
  tournamentId: string,
  ranking: FinalRanking,
  sortingDisplay: SortingDisplay,
): Promise<Ranked[]> {
  const ids = ranking.entries.map((e) => e.entrantId);
  const names = new Map<string, { name: string; rating: number }>();
  if (ranking.kind === "team") {
    const teams = await db.team.findMany({
      where: { tournamentId, id: { in: ids } },
      select: { id: true, name: true },
    });
    for (const team of teams) names.set(team.id, { name: team.name, rating: 0 });
  } else {
    const players = await db.player.findMany({
      where: { tournamentId, id: { in: ids } },
      select: { id: true, name: true, ratingNational: true, ratingInternational: true },
    });
    for (const p of players) {
      names.set(p.id, {
        name: p.name,
        rating: getPlayerRating(p.ratingNational, p.ratingInternational, sortingDisplay),
      });
    }
  }
  return ranking.entries.map((entry) => ({
    id: entry.entrantId,
    rank: entry.rank,
    name: names.get(entry.entrantId)?.name ?? "Unknown",
    rating: names.get(entry.entrantId)?.rating ?? 0,
    // A bracket decides places, not points.
    score: entry.exitStageSystem && isBracketSystem(entry.exitStageSystem) ? null : entry.score,
    tieGroup: entry.exitStageId,
  }));
}

export async function loadPrizeList(
  tournamentId: string,
  tournamentInfo: ReportTournamentInfo,
  options: {
    prizeCurrency: string;
    prizeSplitMethod: string;
    /** Default NONE (D6.3). */
    prizeDoublePrizes?: string;
    /** Default CENT (D6.2). */
    prizeRounding?: string;
    /** The tournament's rounds: whether it is a pipeline is read from them. */
    rounds: readonly ReportStageRound[];
  },
): Promise<PrizeList> {
  const { prizeCurrency, prizeSplitMethod, rounds } = options;
  const prizeConfigs = await db.prizeConfig.findMany({
    where: { tournamentId },
    orderBy: { place: "asc" },
  });
  // Categories with at least one prize, in the categories' order.
  const categories: PrizeCategory[] = (
    (await db.categoryConfig.findMany({
      where: { tournamentId },
      orderBy: [{ type: "asc" }, { priority: "asc" }],
      select: { id: true, name: true, type: true, maxValue: true, minValue: true, genderFilter: true, prizeAmounts: true },
    })) ?? []
  )
    .map((c) => ({ ...c, prizeAmounts: c.prizeAmounts ?? [] }))
    .filter((c) => c.prizeAmounts.length > 0);
  const tournamentBasis: PrizeListBasis = { kind: "tournament" };

  if (prizeConfigs.length === 0 && categories.length === 0) {
    return { basis: tournamentBasis, header: tournamentInfo, entries: [], categoryEntries: [] };
  }
  const ctx: AwardContext = {
    tournamentId,
    prizes: prizeConfigs,
    categories,
    settings: {
      splitMethod: prizeSplitMethod,
      currency: prizeCurrency,
      doublePrizes: options.prizeDoublePrizes === "ALLOWED" ? "ALLOWED" : "NONE",
      rounding: options.prizeRounding === "WHOLE" ? "WHOLE" : "CENT",
    },
  };
  /** No overall ranking (grouped): no category prize either. */
  const groupedCategories = (): Pick<PrizeList, "categoryEntries" | "categoryNotAwarded"> =>
    categories.length > 0 ? { categoryEntries: [], categoryNotAwarded: "grouped" } : { categoryEntries: [] };

  // A round-robin pipeline in its group phase has all its rounds in one stage:
  // read the stages to tell it from a classic round robin.
  const groupedStage = mayBeGroupedStage(tournamentInfo.type, rounds)
    ? await loadReportScoreStages(tournamentId, rounds, tournamentInfo.type)
    : null;

  // A classic tournament: the whole tournament's standings, as before; a
  // knockout's ranked by its bracket (no query for any other type).
  if (!groupedStage && !spansSeveralStages(rounds)) {
    // Only a bracket awaits its ranking: the calls of a score system stay in
    // the same order as before.
    const bracketRanks = isBracketSystem(tournamentInfo.type)
      ? await loadBracketRanks(tournamentId, tournamentInfo.type)
      : null;
    let ranked: Ranked[];
    let leagueNotes: LeagueTableNote[] = [];
    const team = isTeamSystem(tournamentInfo.type);
    if (team) {
      // A team tournament awards its teams (review finding 6 of A12): the
      // team standings, a knockout's ranked by its bracket.
      const standings = await calculateTeamStandings(tournamentId);
      const rows = bracketRanks
        ? rankRowsByBracket(standings.rows, (r) => r.teamId, bracketRanks)
        : standings.rows;
      ranked = rows.map((r) => ({
        id: r.teamId,
        rank: r.rank,
        name: r.name,
        rating: r.averageRating,
        // A bracket decides places, not points.
        score: bracketRanks ? null : r.matchPoints,
      }));
      leagueNotes = await loadLeagueTableNotes(tournamentId, standings.rows, undefined, undefined, standings.reportCounts);
    } else {
      const standings = await calculateStandings(tournamentId);
      const rows = bracketRanks
        ? rankRowsByBracket(standings.rows, (r) => r.playerId, bracketRanks)
        : standings.rows;
      ranked = rows.map((r) => ({
        id: r.playerId,
        rank: r.rank,
        name: r.name,
        rating: r.rating,
        score: bracketRanks ? null : r.score,
      }));
    }
    return {
      basis: tournamentBasis,
      header: tournamentInfo,
      ...(await award(ranked, ctx, team ? "team" : "player")),
      ...(leagueNotes.length > 0 ? { leagueNotes } : {}),
    };
  }

  // The final ranking is FINAL exactly when the terminal stage is COMPLETED
  // (computeFinalRanking); reading the stage rows first spares a running
  // pipeline the ranking of every stage.
  const stageRows = await db.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: { id: true, name: true, status: true, pairingSystem: true },
  });
  const terminal = stageRows[stageRows.length - 1];
  const finalStageName = terminal?.name ?? "";

  // A grouped LAST stage (a pipeline ending in grouped round robins, or the
  // grouped implicit stage of a single-stage round robin): no later stage
  // decides between the groups, so there are no overall places — the final
  // ranking would interleave the groups by in-group rank. No place prize is
  // awarded automatically, also after completion: each group's ranking, and
  // the organiser assigns the prizes. Only a round robin can be grouped.
  if (terminal && (await isGroupedStage(tournamentId, terminal))) {
    const scoreStages = groupedStage ?? (await loadReportScoreStages(tournamentId, rounds)) ?? [];
    const stage = scoreStages.find((s) => s.id === terminal.id);
    return {
      basis: { kind: "grouped", decided: terminal.status === "COMPLETED" },
      header: stage ? reportHeaderForStage(tournamentInfo, stage) : tournamentInfo,
      entries: [],
      groups: stage?.groups ? await rankGroups(tournamentId, stage, stage.groups) : [],
      ...groupedCategories(),
    };
  }

  if (terminal?.status === "COMPLETED") {
    const tournament = await db.tournament.findUnique({ where: { id: tournamentId } });
    const ranking = tournament ? await loadFinalRanking(tournament) : null;
    if (tournament && ranking?.status === "FINAL") {
      const ranked = await rankFinal(tournamentId, ranking, tournament.sortingDisplay);
      return {
        basis: { kind: "final", stageCount: stageRows.length },
        header: tournamentInfo,
        ...(await award(ranked, ctx, ranking.kind === "team" ? "team" : "player")),
      };
    }
  }

  // Still being played: the current score stage's table, preliminary.
  const scoreStages = groupedStage ?? (await loadReportScoreStages(tournamentId, rounds)) ?? [];
  const current = scoreStages[scoreStages.length - 1];
  if (!current) {
    return {
      basis: { kind: "preliminary", stageName: null, finalStageName },
      header: tournamentInfo,
      entries: [],
      categoryEntries: [],
    };
  }

  if (current.groups) {
    return {
      basis: { kind: "preliminaryGrouped", stageName: current.name, finalStageName },
      header: reportHeaderForStage(tournamentInfo, current),
      entries: [],
      groups: await rankGroups(tournamentId, current, current.groups),
      ...groupedCategories(),
    };
  }

  // Stage 0 reads unscoped up to its last round (as the stage reports do);
  // a later stage also by its roster.
  const { lastRound, scope } = current;
  let ranked: Ranked[];
  const team = isTeamSystem(current.pairingSystem);
  if (team) {
    const standings = scope
      ? await calculateTeamStandings(tournamentId, lastRound, scope)
      : await calculateTeamStandings(tournamentId, lastRound);
    ranked = standings.rows.map((r) => ({
      id: r.teamId,
      rank: r.rank,
      name: r.name,
      rating: r.averageRating,
      score: r.matchPoints,
    }));
  } else {
    const standings = scope
      ? await calculateStandings(tournamentId, lastRound, scope)
      : await calculateStandings(tournamentId, lastRound);
    ranked = standings.rows.map((r) => ({
      id: r.playerId,
      rank: r.rank,
      name: r.name,
      rating: r.rating,
      score: r.score,
    }));
  }
  return {
    basis: { kind: "preliminary", stageName: current.name, finalStageName },
    header: reportHeaderForStage(tournamentInfo, current),
    ...(await award(ranked, ctx, team ? "team" : "player")),
  };
}

/**
 * Whether a stage is grouped: a round robin with `StageGroup` rows, or a WAM
 * whose players carry two or more group labels (final review, finding 2).
 * Only these systems can be grouped.
 */
async function isGroupedStage(
  tournamentId: string,
  stage: { id: string; pairingSystem: string },
): Promise<boolean> {
  if (canHaveStageGroups(stage.pairingSystem)) {
    return (await db.stageGroup.count({ where: { stageId: stage.id } })) > 0;
  }
  if (isSystem(stage.pairingSystem, "WAM")) return (await loadWamGroupScopes(tournamentId, stage.id)) !== null;
  return false;
}

/**
 * Each group's ranking of a grouped stage, as of the stage's last completed
 * round: a WAM stage's by its WAM group tables (`loadGroupStandings`).
 */
async function rankGroups(
  tournamentId: string,
  stage: ReportScoreStage,
  groups: NonNullable<ReportScoreStage["groups"]>,
): Promise<PrizeListGroup[]> {
  const team = isTeamSystem(stage.pairingSystem);
  const result: PrizeListGroup[] = [];
  for (const group of groups) {
    const rows: PrizeListGroupRow[] = team
      ? (await calculateTeamStandings(tournamentId, stage.lastRound, group.scope)).rows.map((r) => ({
          rank: r.rank,
          name: r.name,
          rating: r.averageRating,
          score: r.matchPoints,
        }))
      : (await loadGroupStandings(tournamentId, stage.pairingSystem, group, stage.lastRound)).rows.map((r) => ({
          rank: r.rank,
          name: r.name,
          rating: r.rating,
          score: r.score,
        }));
    result.push({ id: group.id, label: group.label, rows });
  }
  return result;
}
