import { z } from "zod";
import { MAX_ENCOUNTER_GAMES } from "@/lib/encounter/config";
import { ENCOUNTER_GAME_RESULTS } from "@/lib/encounter/games";
import { ROUND_GAMES_KEY } from "@/lib/knockout/round-games";
import { MATCH_FORMATS, MAX_MATCH_GAMES, MAX_MATCH_SECTIONS, MAX_WEIGHT, sectionsTotal } from "@/lib/match-format/sections";

/** One section of a match (src/lib/match-format/sections.ts). Whether the time fits the format is a warning, no error. */
const matchSectionSchema = z.object({
  format: z.enum(MATCH_FORMATS),
  timeControl: z.string().trim().min(1).max(32),
  games: z.number().int().min(1).max(MAX_MATCH_GAMES),
  weight: z.number().positive().max(MAX_WEIGHT).multipleOf(0.001),
});

export const matchSectionsSchema = z
  .array(matchSectionSchema)
  .min(1)
  .max(MAX_MATCH_SECTIONS)
  .refine((s) => sectionsTotal(s) <= MAX_MATCH_GAMES, { message: `A match has at most ${MAX_MATCH_GAMES} games` });

/** Round key → the sections of its matches. */
export const koRoundSectionsSchema = z.record(z.string().regex(ROUND_GAMES_KEY), matchSectionsSchema);

const encounterResult = z.enum(ENCOUNTER_GAME_RESULTS);

/** `Pairing.encounterResults`: one entry per game, with its section where the encounter has sections. */
export const storedEncounterSchema = z
  .array(
    z.union([
      encounterResult,
      z.object({
        r: encounterResult,
        f: z.enum(MATCH_FORMATS),
        t: z.string().max(32),
        w: z.number().positive().max(MAX_WEIGHT),
      }),
    ]),
  )
  .max(MAX_ENCOUNTER_GAMES);
