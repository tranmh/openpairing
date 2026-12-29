/**
 * Shared category-filter loading for standings tables
 * (docs/plans/maintainability-refactoring.md, Issue 3, step C3).
 *
 * - `loadCategoryPlayerMap` — the players of a tournament (withdrawn ones
 *   included: they keep their row in the overall table) as the
 *   `PlayerCategoryInfo` map `filterStandingsByCategory` consumes (rating via
 *   `getPlayerRating` with the tournament's sorting display). Used by the
 *   dashboard standings page, the public standings page and the kiosk.
 * - `filterRowsByCategoryId` — resolve a `?category=` id and filter: used by the
 *   public standings page and the kiosk standings snapshot, which share the same
 *   lookup (by id, then a tournament-ownership check). The dashboard does NOT use
 *   it: it resolves the category from its preloaded `tournament.categoryConfigs`
 *   and builds its own `CategoryDef`.
 */
import { db } from "@/lib/db";
import { getPlayerRating } from "@/lib/pairing/converter";
import type { SortingDisplay } from "@/generated/prisma/client";
import { filterStandingsByCategory } from "./filter";
import type { PlayerCategoryInfo } from "./predicate";

/**
 * The players of the tournament, keyed by id, as category-filter input.
 * Withdrawn players included: the overall table keeps their row and points,
 * so the category table does too (Altbach FINDING-14).
 */
export async function loadCategoryPlayerMap(
  tournamentId: string,
  sortingDisplay: SortingDisplay,
): Promise<Map<string, PlayerCategoryInfo>> {
  const players = await db.player.findMany({
    where: { tournamentId },
    select: {
      id: true,
      birthDate: true,
      ratingNational: true,
      ratingInternational: true,
      sex: true,
      klassenstufe: true,
    },
  });
  return new Map(
    players.map((p) => [
      p.id,
      {
        birthDate: p.birthDate,
        rating: getPlayerRating(p.ratingNational, p.ratingInternational, sortingDisplay),
        sex: p.sex,
        klassenstufe: p.klassenstufe,
      },
    ]),
  );
}

/**
 * Filter standings rows by a category id taken from the URL and re-rank them.
 *
 * Returns `rows` unchanged (same array, no query) when `categoryId` is empty, and
 * unchanged after the lookup when the id is unknown or belongs to another
 * tournament — a foreign or stale id shows the full table, never an empty one.
 */
export async function filterRowsByCategoryId<T extends { playerId: string; rank: number }>(
  rows: T[],
  tournamentId: string,
  categoryId: string | undefined,
  sortingDisplay: SortingDisplay,
): Promise<T[]> {
  if (!categoryId) return rows;

  const category = await db.categoryConfig.findUnique({
    where: { id: categoryId },
    select: { tournamentId: true, type: true, minValue: true, maxValue: true, genderFilter: true },
  });
  if (!category || category.tournamentId !== tournamentId) return rows;

  const playerMap = await loadCategoryPlayerMap(tournamentId, sortingDisplay);
  return filterStandingsByCategory(
    rows,
    {
      type: category.type,
      minValue: category.minValue ?? null,
      maxValue: category.maxValue ?? 0,
      genderFilter: (category.genderFilter ?? null) as "F" | "M" | null,
    },
    playerMap,
  );
}
