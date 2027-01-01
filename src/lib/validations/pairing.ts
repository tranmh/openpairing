import { z } from "zod";

export const pairingUpdateSchema = z.object({
  pairingId: z.string().min(1),
  whitePlayerId: z.string().min(1),
  blackPlayerId: z.string().nullable(),
  boardNumber: z.number().int().positive(),
});

export const pairingAdditionSchema = z.object({
  whitePlayerId: z.string().min(1),
  blackPlayerId: z.string().nullable(),
  boardNumber: z.number().int().positive(),
});

export const batchPairingMutationSchema = z.object({
  updates: z.array(pairingUpdateSchema).default([]),
  deletions: z.array(z.string().min(1)).default([]),
  additions: z.array(pairingAdditionSchema).default([]),
});

export type BatchPairingMutation = z.infer<typeof batchPairingMutationSchema>;

/** One team match placed in the team pairing editor; `awayTeamId: null` is a team bye. */
const teamMatchEditSchema = z.object({
  homeTeamId: z.string().min(1),
  awayTeamId: z.string().min(1).nullable(),
  /** 1-based place in the editor's list (knockout: the bracket slot order). */
  position: z.number().int().positive().optional(),
});

/**
 * Body of `PATCH /api/tournaments/[id]/rounds/[roundNumber]/team-pairings`
 * (the team pairing editor, docs/plans/arbiter-flexibility.md Phase 2).
 * Acknowledgements (`acknowledge: ["TEAM_WITHDRAWN"]`) and the FIDE-mode
 * `breakGlass` are read from the raw body.
 */
export const teamPairingMutationSchema = z.object({
  additions: z.array(teamMatchEditSchema).default([]),
  deletions: z.array(z.string().min(1)).default([]),
  updates: z.array(teamMatchEditSchema.extend({ teamPairingId: z.string().min(1) })).default([]),
});

export type TeamPairingMutationBody = z.infer<typeof teamPairingMutationSchema>;

/**
 * Narrow color-correction action: swap White/Black on one or more games of a
 * PAIRED or IN_PROGRESS round. `breakGlass` mirrors the manual-pairing PATCH —
 * it irreversibly revokes FIDE mode and proceeds.
 */
export const swapColorsSchema = z.object({
  pairingIds: z.array(z.string().min(1)).min(1),
  breakGlass: z.boolean().optional(),
});

export type SwapColors = z.infer<typeof swapColorsSchema>;

/** Body of `PATCH …/rounds/[roundNumber]/pairings/board`: put the table of this game on another board. */
export const moveBoardSchema = z.object({
  pairingId: z.string().min(1),
  boardNumber: z.number().int().min(1).max(9999),
});

/**
 * Body of `POST /api/tournaments/[id]/rounds/[roundNumber]/regenerate`
 * (MCP `regenerate_round`). Empty / absent body = full regenerate (every
 * pairing of the round is replaced). `keepPaired: true` = SWISS only: keep the
 * boards the arbiter already paired by hand (+ requested byes) and let the
 * engine pair every remaining player.
 */
export const regenerateRoundSchema = z.object({
  keepPaired: z.boolean().optional(),
});

export type RegenerateRound = z.infer<typeof regenerateRoundSchema>;

export const exclusionPutSchema = z.object({
  playerIds: z.array(z.string().min(1)),
  // Optional: the players' pending bye requests the client showed (GET
  // `pendingPlayerIds`). One of them not in `playerIds` was unticked by the
  // arbiter and is rejected; a pending request not named here (it came in
  // while the dialog was open, or the client does not send the field) stays
  // pending.
  pendingPlayerIds: z.array(z.string().min(1)).optional(),
});

export type ExclusionPut = z.infer<typeof exclusionPutSchema>;

/**
 * Body for `POST /api/tournaments/[id]/rounds/[roundNumber]/resolve-tied-match`
 * (MCP `resolve_tied_match`; KNOCKOUT + KNOCKOUT_TEAM). `winnerId` is a
 * player id for KO, a team id for KO_TEAM.
 */
export const resolveTiedMatchSchema = z.object({
  slotNumber: z.number().int().positive(),
  winnerId: z.string().min(1),
});
export type ResolveTiedMatch = z.infer<typeof resolveTiedMatchSchema>;
