import { z } from "zod";
import {
  MOVER_DIRECTIONS,
  MOVER_WINDOWS,
  MOVERS_DEFAULT_LIMIT,
  MOVERS_DEFAULT_WINDOW,
  MOVERS_MAX_LIMIT,
  type MoverWindowDays,
} from "@/lib/rankings/movers";

/**
 * Query params for the biggest-movers board (page + movers.json API). The window
 * is a closed set (30/90/365 days) rather than a free number so the query can
 * never be pointed at an unbounded history scan; unknown values fail closed
 * (400 on the API, notFound on the page). No pagination: this is a top-N board,
 * so `limit` is clamped instead (see MOVERS_MAX_LIMIT).
 */
export const moversQuerySchema = z.object({
  type: z
    .enum(["DWZ", "FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"])
    .default("DWZ"),
  window: z
    .enum(MOVER_WINDOWS.map(String) as ["30", "90", "365"])
    .default(String(MOVERS_DEFAULT_WINDOW) as "30")
    .transform((v) => Number(v) as MoverWindowDays),
  direction: z.enum(MOVER_DIRECTIONS).default("up"),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MOVERS_MAX_LIMIT)
    .default(MOVERS_DEFAULT_LIMIT),
});

export type MoversQueryValues = z.infer<typeof moversQuerySchema>;
