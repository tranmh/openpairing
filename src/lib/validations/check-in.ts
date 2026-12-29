import { z } from "zod";

/**
 * Body for `POST /api/tournaments/[id]/check-ins/manual` (MCP
 * `check_in_player`): arbiter checks a player in by id.
 */
export const manualCheckInSchema = z.object({
  playerId: z.string().min(1),
});
export type ManualCheckIn = z.infer<typeof manualCheckInSchema>;

/**
 * Body for `POST /api/tournaments/[id]/check-ins/scan` (QR scanner; reachable
 * via MCP `call_api` only). `signature` is the HMAC from the player's QR code.
 */
export const checkInScanSchema = z.object({
  playerId: z.string().min(1),
  signature: z.string().min(1).optional(),
});
export type CheckInScan = z.infer<typeof checkInScanSchema>;
