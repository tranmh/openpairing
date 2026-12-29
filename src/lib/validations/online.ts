// Online play (docs/plans/online-play.md): request bodies of the player and
// arbiter routes, and the tournament's online settings.

import { z } from "zod";
import { MAX_BASE_MINUTES, MAX_INCREMENT_SECONDS, MIN_BASE_MINUTES } from "@/lib/online/clock";
import { PLAYER_ACTIONS } from "@/lib/online/decide";
import { ADJUDICATION_RESULTS } from "@/lib/online/outcome";

export const UCI_PATTERN = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
export const CHAT_MAX_LENGTH = 500;
/** The most an arbiter may set a clock to: 24 hours. */
export const MAX_CLOCK_MS = 24 * 60 * 60 * 1000;

export const onlineMoveSchema = z.object({
  uci: z.string().min(4).max(5).regex(UCI_PATTERN),
});
export type OnlineMoveInput = z.infer<typeof onlineMoveSchema>;

export const onlineActionSchema = z.object({
  action: z.enum(PLAYER_ACTIONS),
});
export type OnlineActionInput = z.infer<typeof onlineActionSchema>;

export const onlineChatSchema = z.object({
  text: z.string().trim().min(1).max(CHAT_MAX_LENGTH),
});
export type OnlineChatInput = z.infer<typeof onlineChatSchema>;

const clockMs = z.number().int().min(0).max(MAX_CLOCK_MS);

/** The arbiter's PATCH body. `restart` is answered by the start (one board), the rest by `controlGame`. */
export const arbiterControlSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("set-clocks"), whiteMs: clockMs, blackMs: clockMs }),
  z.object({ action: z.literal("adjudicate"), result: z.enum(ADJUDICATION_RESULTS) }),
  z.object({ action: z.literal("abort") }),
  z.object({ action: z.literal("restart") }),
]);
export type ArbiterControlInput = z.infer<typeof arbiterControlSchema>;

/** Start a round, or (with one id) restart one board. */
export const onlineStartSchema = z
  .object({
    pairingId: z.string().min(1).optional(),
    boardPairingId: z.string().min(1).optional(),
  })
  .refine((body) => !(body.pairingId && body.boardPairingId), {
    message: "pairingId and boardPairingId are exclusive",
    path: ["boardPairingId"],
  });
export type OnlineStartInput = z.infer<typeof onlineStartSchema>;

export const ONLINE_SETTINGS_DEFAULTS = {
  onlinePlay: false,
  onlineBaseMinutes: 15,
  onlineIncrementSeconds: 10,
  onlineChatEnabled: true,
} as const;

/** The tournament's online-play columns, with their bounds. */
export const onlineSettingsSchema = z.object({
  onlinePlay: z.boolean(),
  onlineBaseMinutes: z.number().int().min(MIN_BASE_MINUTES).max(MAX_BASE_MINUTES),
  onlineIncrementSeconds: z.number().int().min(0).max(MAX_INCREMENT_SECONDS),
  onlineChatEnabled: z.boolean(),
});
export type OnlineSettingsInput = z.infer<typeof onlineSettingsSchema>;
