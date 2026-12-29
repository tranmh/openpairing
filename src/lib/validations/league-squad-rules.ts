/**
 * The Zod schema of a division's squad-list rules (`Tournament.leagueSquadRules`,
 * JSON text; docs/plans/league-wto-port.md, phase 1). Every key optional: an
 * absent key is the WTO value (`WTO_SQUAD_RULES`, src/lib/league/squad-rules.ts).
 * Its own module, like ./lineup-rules.ts: the tournament settings schema imports it.
 */
import { z } from "zod";
import { readDivisionSquadRules, SQUAD_CHANGE_WINDOW_MODES, squadRulesText } from "@/lib/league/squad-rules";
import { isParseableDateString } from "./date-string";

const dayText = z
  .string()
  .trim()
  .refine((v) => isParseableDateString(v), { message: "A date (YYYY-MM-DD)" })
  .nullable()
  .optional();
/** A rating date: a calendar day, or `MM-DD` (the same day every season). */
const referenceDay = z
  .string()
  .trim()
  .refine((v) => /^\d{2}-\d{2}$/.test(v) || isParseableDateString(v), { message: "A date (YYYY-MM-DD or MM-DD)" })
  .nullable()
  .optional();

export const divisionSquadRulesSchema = z
  .object({
    maxSize: z.number().int().min(1).max(60).optional(),
    youthExtraPlaces: z.number().int().min(0).max(10).optional(),
    regularsPerTeam: z.number().int().min(1).max(30).nullable().optional(),
    maxTeamsPerPlayer: z.number().int().min(1).max(10).optional(),
    reserveOnlyHigher: z.boolean().optional(),
    changeWindow: z
      .object({
        mode: z.enum(SQUAD_CHANGE_WINDOW_MODES).optional(),
        lastRounds: z.number().int().min(1).max(30).optional(),
        untilDate: dayText,
      })
      .optional(),
    lateApproval: z.boolean().optional(),
    guestMax: z.number().int().min(0).max(30).optional(),
    topBoards: z
      .object({
        count: z.number().int().min(1).max(30).nullable().optional(),
        pool: z.number().int().min(1).max(60).optional(),
        referenceDate: referenceDay,
      })
      .optional(),
    allowJointTeams: z.boolean().optional(),
    jointTeamsPromote: z.boolean().optional(),
  })
  .strict()
  .refine((r) => r.regularsPerTeam == null || r.maxSize === undefined || r.regularsPerTeam <= r.maxSize, {
    message: "More regulars than places on the list",
    path: ["regularsPerTeam"],
  })
  .refine((r) => r.topBoards?.count == null || r.topBoards.pool === undefined || r.topBoards.count <= r.topBoards.pool, {
    message: "More top boards than strong players to choose from",
    path: ["topBoards"],
  });
export type DivisionSquadRulesInput = z.infer<typeof divisionSquadRulesSchema>;

/** Whether a stored / sent text is a valid value (null and "" are: the WTO defaults). */
export function isValidSquadRulesText(text: string | null | undefined): boolean {
  if (text === null || text === undefined || text === "") return true;
  try {
    return divisionSquadRulesSchema.safeParse(JSON.parse(text)).success;
  } catch {
    return false;
  }
}

/**
 * A stored or restored `leagueSquadRules` text, normalised: the keys that
 * differ from the WTO, as JSON — or null for an empty, unreadable or invalid
 * one (a backup of another version must not leave a value that fails every
 * later settings save).
 */
export function normalizeSquadRulesText(text: string | null | undefined): string | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!divisionSquadRulesSchema.safeParse(raw).success) return null;
  return squadRulesText(readDivisionSquadRules(raw));
}
