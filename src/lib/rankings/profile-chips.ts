import { db } from "@/lib/db";
import type { RankingEntry } from "@/generated/prisma/client";
import {
  AGE_ADJUSTED_COLUMN,
  AGE_ADJUSTED_TYPES,
  PERCENTILE_COLUMN,
  RATING_COLUMN,
  type AgeAdjustedRankingType,
  type RankingType,
} from "./ranking-query";
import {
  narrowestBracket,
  topSharePercent,
  type PercentileCohort,
} from "./percentile";
import { pacePercentile } from "./milestones";
import { loadMilestonePaceCohort } from "./milestone-query";

/**
 * "#12 in SC Musterstadt · #418 in Bayern" chips for the public player
 * profile, computed against the materialized ranking directory.
 *
 * Ranked by the person's primary rating type (DWZ first — the profile is
 * DWZ-centric — then FIDE Standard/Rapid/Blitz). Standard competition ranking:
 * 1 + players with a strictly higher rating in the scope, active players only.
 * Inactive persons get no chips (they hold no place in the active-only lists).
 */

export interface RankChip {
  scope: "club" | "state";
  /** Club name / Bundesland the rank is within. */
  scopeName: string;
  rank: number;
  /** Ranking-directory URL showing the person's list. */
  href: string;
}

const TYPE_PRIORITY: RankingType[] = [
  "DWZ",
  "FIDE_STANDARD",
  "FIDE_RAPID",
  "FIDE_BLITZ",
];

function primaryType(person: RankingEntry): RankingType | null {
  for (const type of TYPE_PRIORITY) {
    if (person[RATING_COLUMN[type]] !== null) return type;
  }
  return null;
}

function typeParam(type: RankingType): string {
  return type === "DWZ" ? "" : `type=${type}&`;
}

async function findRankingPerson(keys: {
  pkz: string | null;
  fideId: string | null;
}): Promise<RankingEntry | null> {
  // personKey is fideId-first (see refresh-rankings), so try the fide key
  // before the pkz fallback — a DSB player with a FIDE-ID is keyed fide:….
  const candidates = [
    ...(keys.fideId ? [`fide:${keys.fideId.trim()}`] : []),
    ...(keys.pkz ? [`pkz:${keys.pkz.trim()}`] : []),
  ];
  for (const personKey of candidates) {
    const person = await db.rankingEntry.findUnique({ where: { personKey } });
    if (person) return person;
  }
  return null;
}

export async function loadRankChips(keys: {
  pkz: string | null;
  fideId: string | null;
}): Promise<RankChip[]> {
  const person = await findRankingPerson(keys);
  if (!person || !person.active) return [];

  const type = primaryType(person);
  if (!type) return [];
  const column = RATING_COLUMN[type];
  const value = person[column]!;

  const chips: RankChip[] = [];

  if (person.clubSlug && person.club) {
    const better = await db.rankingEntry.count({
      where: { active: true, clubSlug: person.clubSlug, [column]: { gt: value } },
    });
    chips.push({
      scope: "club",
      scopeName: person.club,
      rank: better + 1,
      href: `/public/players/rankings?${typeParam(type)}club=${encodeURIComponent(person.clubSlug)}`,
    });
  }

  if (person.state) {
    const better = await db.rankingEntry.count({
      where: { active: true, state: person.state, [column]: { gt: value } },
    });
    chips.push({
      scope: "state",
      scopeName: person.state,
      rank: better + 1,
      href: `/public/players/rankings?${typeParam(type)}state=${encodeURIComponent(person.state)}`,
    });
  }

  return chips;
}

/**
 * "Top 3 % der U16" identity-strip badge — the stored current-bracket
 * percentile of the person's primary rating type. Null for inactive players,
 * players without a percentile (cohort < MIN_COHORT_SIZE or not yet rebuilt),
 * or persons not in the directory.
 */
export interface PercentileBadgeData {
  type: RankingType;
  /** 0..100, share of the bracket cohort with rating ≤ this player's. */
  percentile: number;
  /** Badge-ready "Top {share} %" value (≥ 1). */
  share: number;
  /** The cohort the percentile is within; "ALL" = all active players. */
  bracket: PercentileCohort;
  /** Ranking-directory URL showing that cohort's list. */
  href: string;
}

export async function loadPercentileBadge(keys: {
  pkz: string | null;
  fideId: string | null;
}): Promise<PercentileBadgeData | null> {
  const person = await findRankingPerson(keys);
  if (!person || !person.active) return null;

  const type = primaryType(person);
  if (!type) return null;
  const percentile = person[PERCENTILE_COLUMN[type]];
  if (percentile === null) return null;

  const bracket = narrowestBracket(person.birthYear, new Date().getFullYear());
  const bracketParam = bracket === "ALL" ? "" : `ageBracket=${bracket}&`;
  return {
    type,
    percentile,
    share: topSharePercent(percentile),
    bracket,
    href: `/public/players/rankings?${typeParam(type)}${bracketParam}`.replace(
      /[?&]$/,
      "",
    ),
  };
}

/**
 * "Age-adjusted +120" badge — the age-adjusted rating (rating − same-birth-year
 * cohort median), now for players of ANY age. Null for inactive players,
 * players whose cohort is too thin / who lack a birth year (no score
 * materialized), or persons not in the directory. Ranked by the person's
 * primary age-adjusted type (DWZ first, then FIDE Std/Rapid/Blitz). The
 * cohort-relative percentile lives on the separate percentile badge, so this
 * one shows the signed points only.
 */
export interface TalentIndexBadgeData {
  type: AgeAdjustedRankingType;
  /** The age-adjusted score, signed (may be negative). */
  score: number;
  /** "Age-adjusted rating" directory URL for the person's age window. */
  href: string;
}

function primaryAgeAdjustedType(
  person: RankingEntry,
): AgeAdjustedRankingType | null {
  for (const type of AGE_ADJUSTED_TYPES) {
    if (person[AGE_ADJUSTED_COLUMN[type]] !== null) return type;
  }
  return null;
}

export async function loadTalentIndexBadge(keys: {
  pkz: string | null;
  fideId: string | null;
}): Promise<TalentIndexBadgeData | null> {
  const person = await findRankingPerson(keys);
  if (!person || !person.active) return null;

  const type = primaryAgeAdjustedType(person);
  if (!type) return null;
  const score = person[AGE_ADJUSTED_COLUMN[type]];
  if (score === null) return null;

  // Deep-link to the age-adjusted directory scoped to the person's narrowest
  // bracket (ALL = no filter, i.e. adults 25–49 and everyone else all-ages).
  const bracket = narrowestBracket(person.birthYear, new Date().getFullYear());
  const bracketParam = bracket === "ALL" ? "" : `ageBracket=${bracket}&`;
  return {
    type,
    score,
    href: `/public/players/talent-index?${typeParam(type)}${bracketParam}`.replace(
      /[?&]$/,
      "",
    ),
  };
}

/**
 * "+140 ggü. DWZ über 32 Partien" chip — the underrated-player detector's
 * performance-vs-DWZ gap for the profile. `findRankingPerson` (fide-first key
 * ladder), null for inactive persons or persons not in the directory, and null
 * when `dwzPerfGap` is null (below MIN_PERF_GAMES or no published DWZ): the chip
 * stays off rather than emitting "not enough games" noise on every profile —
 * the leaderboard footnote explains the threshold. `games` (perfGameCount) is
 * always present alongside a non-null gap.
 */
export interface PerfGapChipData {
  /** dwzPerfGap, signed (positive = results outrun the rating). */
  gap: number;
  /** perfGameCount — qualifying games behind the gap. */
  games: number;
  /** Underrated-player leaderboard URL. */
  href: string;
}

export async function loadPerfGapChip(keys: {
  pkz: string | null;
  fideId: string | null;
}): Promise<PerfGapChipData | null> {
  const person = await findRankingPerson(keys);
  if (!person || !person.active) return null;
  if (person.dwzPerfGap === null || person.perfGameCount === null) return null;
  return {
    gap: person.dwzPerfGap,
    games: person.perfGameCount,
    href: "/public/players/perf-gap",
  };
}

/**
 * "#12 for 2010" chip — the person's rank within their EXACT birth-year cohort
 * by their primary rating (active players only, standard competition ranking).
 * The age-cohort companion to the club/state rank chips. Not a link: no page
 * lists an exact single birth year, and pointing at the bracket- or
 * percentile-sorted directory would land the visitor somewhere they are not
 * #N. Null for inactive / unrated / birth-year-less persons or non-directory
 * players. Rides the (active, birthYear) index.
 */
export interface AgeRankChip {
  birthYear: number;
  rank: number;
}

export async function loadAgeRankChip(keys: {
  pkz: string | null;
  fideId: string | null;
}): Promise<AgeRankChip | null> {
  const person = await findRankingPerson(keys);
  if (!person || !person.active || person.birthYear === null) return null;

  const type = primaryType(person);
  if (!type) return null;
  const ratingColumn = RATING_COLUMN[type];
  const rating = person[ratingColumn];
  if (rating === null) return null;

  const higher = await db.rankingEntry.count({
    where: {
      active: true,
      birthYear: person.birthYear,
      [ratingColumn]: { gt: rating },
    },
  });
  return { birthYear: person.birthYear, rank: higher + 1 };
}

/**
 * "1600 erreicht mit 11,4 — schneller als 97 %" chip — the milestone-record
 * view of the person's rating history. Shows the HIGHEST threshold the person
 * has crossed for their primary type. Prefers the highest UNCENSORED crossing
 * (an observed age with a pace percentile among everyone who ever reached it);
 * if only censored ("≤ age", minimum-known-age) crossings exist, returns the
 * upper-bound variant without a percentile. Null when the person is not in the
 * directory, has no crossing with a computable age, or (for a valid subjectKey)
 * has no crossings at all. Unlike the other chips this one is shown for
 * inactive persons too — a record ("youngest to reach X") does not lapse when a
 * player goes passive.
 */
export interface MilestoneChipData {
  threshold: number;
  /** Age at crossing (one decimal). Upper bound when `censored`. */
  age: number;
  censored: boolean;
  /** Pace percentile ("faster than N %"); null when censored or cohort < 30. */
  pace: number | null;
  /** Deep-link to the matching record board. */
  href: string;
}

export async function loadMilestoneChip(keys: {
  pkz: string | null;
  fideId: string | null;
}): Promise<MilestoneChipData | null> {
  const person = await findRankingPerson(keys);
  if (!person) return null;

  const type = primaryType(person);
  if (!type) return null;
  const subjectKey = type === "DWZ" ? person.pkz : person.fideId;
  if (!subjectKey) return null;

  const crossings = await db.milestoneCrossing.findMany({
    where: { type, subjectKey, ageAtCrossing: { not: null } },
    orderBy: { threshold: "desc" },
    select: { threshold: true, ageAtCrossing: true, censored: true },
  });
  if (crossings.length === 0) return null;

  // Prefer the highest UNCENSORED crossing (observed age); otherwise the
  // highest censored one (upper bound). `crossings` is already threshold-desc,
  // so the first match of each kind is the highest.
  const chosen = crossings.find((c) => !c.censored) ?? crossings[0];
  const age = chosen.ageAtCrossing as number;

  let pace: number | null = null;
  if (!chosen.censored) {
    const cohortAges = await loadMilestonePaceCohort(type, chosen.threshold);
    pace = pacePercentile(age, cohortAges);
  }

  const typeParamStr = typeParam(type);
  return {
    threshold: chosen.threshold,
    age,
    censored: chosen.censored,
    pace,
    href: `/public/players/milestones?${typeParamStr}threshold=${chosen.threshold}`,
  };
}
