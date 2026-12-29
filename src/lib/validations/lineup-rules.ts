/**
 * The Zod schema of a division's lineup rules (`Tournament.leagueLineupRules`,
 * docs/plans/team-leagues.md, Phase 4). Its own module: the tournament
 * settings schema imports it, and src/lib/validations/lineup.ts (which reads
 * the player schemas) would make that import circular.
 */
import { z } from "zod";
import { LINEUP_RULES, LINEUP_VIOLATION_MODES, type LineupRule } from "@/lib/league/lineup-rules";

/** Rule keys an older form or backup may carry that are never stored. */
const DROPPED_RULE_KEYS: ReadonlySet<string> = new Set(["duplicate", "higherRegular"]);

const count = (max: number) => z.number().int().min(0).max(max).nullable().optional();

/** A division's lineup rules (`Tournament.leagueLineupRules`). */
export const divisionLineupRulesSchema = z.object({
  rules: z
    .record(z.string(), z.boolean())
    .refine((r) => Object.keys(r).every((k) => (LINEUP_RULES as readonly string[]).includes(k) || DROPPED_RULE_KEYS.has(k)), {
      message: "Unknown lineup rule",
    })
    // `duplicate` is not switchable (review finding m1), `higherRegular` is
    // gone (league WTO port, phase 2: eligibility is the team list, rule
    // `teamList`): accepted from an older form or backup, never stored.
    .transform((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !DROPPED_RULE_KEYS.has(k))) as Partial<Record<LineupRule, boolean>>)
    .optional(),
  minPlayers: count(30),
  forfeitCap: count(30),
  // League WTO port, phase 1 (moved from the season's Event columns; an
  // absent key = the WTO value, null = off; src/lib/league/lineup-rules.ts).
  lockInAppearances: count(50),
  guestsPerMatch: count(20),
  violations: z.enum(LINEUP_VIOLATION_MODES).optional(),
  // League WTO port, phase 4: SVW WTO § 12 (4) Satz 2 (absent = true).
  weekendIsOneDay: z.boolean().optional(),
  postponeLastRound: z.boolean().optional(),
  postponePastNextRound: z.boolean().optional(),
});
export type DivisionLineupRulesInput = z.infer<typeof divisionLineupRulesSchema>;

/**
 * A stored or restored `leagueLineupRules` text, normalised (review finding
 * m10): the value the schema accepts, written back as JSON (a key stored as
 * null stays: off, not the WTO default) — or null for an
 * empty, unreadable or invalid one (a backup of another version must not
 * leave a value that fails every later settings save).
 */
export function normalizeLineupRulesText(text: string | null | undefined): string | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = divisionLineupRulesSchema.safeParse(raw);
  if (!parsed.success) return null;
  const value: Record<string, unknown> = {};
  if (parsed.data.rules && Object.keys(parsed.data.rules).length > 0) value.rules = parsed.data.rules;
  // A value key absent means the WTO value, null means off: both survive as they were.
  for (const key of ["minPlayers", "forfeitCap", "lockInAppearances", "guestsPerMatch", "violations", "weekendIsOneDay", "postponeLastRound", "postponePastNextRound"] as const) {
    if (parsed.data[key] !== undefined) value[key] = parsed.data[key];
  }
  return Object.keys(value).length > 0 ? JSON.stringify(value) : null;
}
