import { z } from "zod";
import { CATEGORY_TYPES, MAX_GRADE, categoryHasLowerBound } from "@/lib/category/predicate";
import { categoryPrizeAmountsSchema } from "./prize";

// genderFilter is a modifier, not a CategoryType variant. Empty string from
// the UI projection is normalized to null so we always store either "F",
// "M", or NULL — never "".
//
// The `.optional()` must wrap the OUTSIDE of the preprocess pipe. In Zod v4 a
// preprocess wrapper is itself treated as a required object key even when its
// inner schema is optional, so an omitted genderFilter would otherwise fail
// with "expected nonoptional, received undefined". Marking the pipe optional
// lets callers (tests, API clients, copy-tournament) omit the field entirely
// (→ undefined → stored as NULL, identical to "no gender filter").
const genderFilterSchema = z
  .preprocess(
    (v) => (v === "" ? null : v),
    z.enum(["F", "M"]).nullable(),
  )
  .nullable()
  .optional();

const categoryConfigItemSchema = z
  .object({
    // The stored row this category is (from the GET): a rename or a type
    // change keeps the row and its prizes. Omitted = matched by type + name,
    // else a new category (src/lib/category/save-plan.ts).
    id: z.string().min(1).max(64).optional(),
    type: z.enum(CATEGORY_TYPES),
    name: z.string().min(1).max(50),
    maxValue: z.number().int().positive(),
    // Optional inclusive lower bound for RATING ranges (e.g. 1850–1999) and
    // GRADE ranges (grades 5–7: minValue 5, maxValue 7).
    // NULL/omitted = open-ended below. Ignored for AGE / AGE_MIN.
    minValue: z.number().int().nonnegative().nullable().optional(),
    priority: z.number().int().nonnegative(),
    genderFilter: genderFilterSchema,
    // Category prizes (D6.3), highest first. Omitted = the matched stored
    // row keeps its prizes.
    prizeAmounts: categoryPrizeAmountsSchema.optional(),
  })
  .refine(
    (item) => {
      if (item.type === "AGE" || item.type === "AGE_MIN") {
        return item.maxValue >= 1920 && item.maxValue <= new Date().getFullYear();
      }
      // GRADE: school grades 1..MAX_GRADE (both bounds inclusive).
      if (item.type === "GRADE") {
        return item.maxValue <= MAX_GRADE && (item.minValue == null || item.minValue >= 1);
      }
      // RATING: 0–9999. The upper bound is wider than any plausible rating
      // because the "Women" preset uses maxValue=9999 as a sentinel
      // ("everyone female, no rating cap").
      return item.maxValue <= 9999;
    },
    { message: "maxValue out of range for category type", path: ["maxValue"] },
  )
  .refine(
    (item) => {
      // RATING / GRADE ranges: lower bound must not exceed the upper bound.
      if (categoryHasLowerBound(item.type) && item.minValue != null) {
        return item.minValue <= item.maxValue;
      }
      return true;
    },
    { message: "minValue must not exceed maxValue", path: ["minValue"] },
  );

export const categoryConfigPutSchema = z.object({
  categories: z
    .array(categoryConfigItemSchema)
    .refine(
      (items) => {
        const seen = new Set<string>();
        for (const item of items) {
          const key = `${item.type}:${item.name}`;
          if (seen.has(key)) return false;
          seen.add(key);
        }
        return true;
      },
      { message: "Duplicate category names within the same type" },
    ),
});

export type CategoryConfigPutInput = z.infer<typeof categoryConfigPutSchema>;
