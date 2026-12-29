/**
 * Pure validation for the category editor. The add-row handlers used to
 * carry these checks inline; with in-place row editing the same rules must
 * run again at save time, so they live here once — testable without React.
 * Mirrors the Zod refinements guarding PUT /api/tournaments/[id]/categories.
 */

import { MAX_GRADE, categoryHasLowerBound, type CategoryKind } from "@/lib/category/predicate";

export type CategoryGenderFilter = "F" | "M" | null;

export interface CategoryDraft {
  type: CategoryKind;
  name: string;
  maxValue: number;
  minValue?: number | null;
  genderFilter?: CategoryGenderFilter;
}

export type CategoryValidationError =
  | { code: "emptyName"; type: CategoryDraft["type"] }
  | { code: "invalidValue"; name: string }
  | { code: "minAboveMax"; name: string }
  | { code: "seniorYearOutOfRange"; name: string }
  | { code: "gradeOutOfRange"; name: string }
  | { code: "duplicateName"; name: string };

export const SENIOR_MIN_BIRTH_YEAR = 1920;

/** Returns the first violation, or null when every row is valid. */
export function validateCategoryItems(
  items: CategoryDraft[],
  currentYear: number,
): CategoryValidationError | null {
  const seen = new Set<string>();
  for (const item of items) {
    const name = item.name.trim();
    if (!name) return { code: "emptyName", type: item.type };

    if (!Number.isFinite(item.maxValue)) {
      return { code: "invalidValue", name };
    }

    if (categoryHasLowerBound(item.type) && item.minValue != null) {
      if (!Number.isFinite(item.minValue) || item.minValue > item.maxValue) {
        return { code: "minAboveMax", name };
      }
    }

    if (
      item.type === "AGE_MIN" &&
      (item.maxValue < SENIOR_MIN_BIRTH_YEAR || item.maxValue > currentYear)
    ) {
      return { code: "seniorYearOutOfRange", name };
    }

    if (
      item.type === "GRADE" &&
      (item.maxValue < 1 || item.maxValue > MAX_GRADE || (item.minValue != null && item.minValue < 1))
    ) {
      return { code: "gradeOutOfRange", name };
    }

    // Same uniqueness key as the Zod dup-name refinement and the
    // @@unique([tournamentId, type, name]) constraint — gender variants of
    // the same name are distinct rows.
    const key = `${item.type}|${name}|${item.genderFilter ?? ""}`;
    if (seen.has(key)) return { code: "duplicateName", name };
    seen.add(key);
  }
  return null;
}
