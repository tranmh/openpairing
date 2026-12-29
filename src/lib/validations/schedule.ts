import { z } from "zod";

export const scheduleItemSchema = z.object({
  roundNumber: z.number().int().min(1),
  // ISO 8601 with a zone: "Z" or an offset such as "+02:00" (both name one
  // instant; `new Date` stores the same moment).
  dateTime: z.string().datetime({ offset: true }),
});

export const schedulePutSchema = z.object({
  // RoundSchedule is unique on (tournamentId, roundNumber): a round listed
  // twice made the replacing createMany fail (a 500, not a 400).
  schedules: z.array(scheduleItemSchema).refine(
    (items) => new Set(items.map((s) => s.roundNumber)).size === items.length,
    { message: "Each round may be scheduled only once" },
  ),
});

export type SchedulePutInput = z.infer<typeof schedulePutSchema>;
