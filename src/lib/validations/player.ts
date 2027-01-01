import { z } from "zod";
import { contactEmail } from "./email";
import { sortingDisplaySchema } from "./tournament";
import { missedRoundsSchema } from "@/lib/late-entry/missed-rounds";
import { ratingSchema } from "./rating";

// Birth date may be entered either as a bare 4-digit year ("1966") or a full
// ISO date ("1966-03-21"). Year-only is the common case for arbiters who only
// know the Jahrgang. Anything else (2-digit year, partial date, free text,
// impossible month/day) is rejected with a real validation error instead of
// being silently coerced to NULL on the server.
const YEAR_ONLY_RE = /^\d{4}$/;
const FULL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// A plausible chess birth year: nobody predates this and a birth date can't be
// in the future. Bounds the value so downstream age categories (which derive
// age from getFullYear()) never compute a negative or absurd age.
const MIN_BIRTH_YEAR = 1900;
function isValidBirthYear(y: number): boolean {
  return y >= MIN_BIRTH_YEAR && y <= new Date().getFullYear();
}

export function isValidBirthDateInput(value: string): boolean {
  if (YEAR_ONLY_RE.test(value)) {
    return isValidBirthYear(parseInt(value, 10));
  }
  if (!FULL_DATE_RE.test(value)) return false;
  // Confirm it's a real calendar date (rejects 1966-13-01, 1966-02-31, …).
  const [y, m, d] = value.split("-").map((p) => parseInt(p, 10));
  if (!isValidBirthYear(y)) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/** Normalize a validated birthDate form value to a Date for persistence.
 *  A year-only value ("1966") becomes January 1st of that year. Empty /
 *  undefined becomes null. Assumes the input already passed the schema. */
export function normalizeBirthDate(value: string | undefined | null): Date | null {
  if (!value) return null;
  const iso = YEAR_ONLY_RE.test(value) ? `${value}-01-01` : value;
  return new Date(iso);
}

/** Longest public / staff remark of a player. */
export const PLAYER_REMARK_MAX_LENGTH = 500;

const birthDateSchema = z
  .string()
  .optional()
  .refine((v) => v === undefined || v === "" || isValidBirthDateInput(v), {
    message: "Enter a year (e.g. 1966) or a full date (YYYY-MM-DD)",
  });

export const playerFormSchema = z.object({
  name: z.string().trim().min(1, "Player name is required"),
  // An internationalized domain is accepted (src/lib/validations/email.ts).
  email: contactEmail().optional().or(z.literal("")),
  title: z.string().optional(),
  ratingNational: ratingSchema,
  ratingInternational: ratingSchema,
  fideId: z.string().optional(),
  nationalId: z.string().optional(),
  birthDate: birthDateSchema,
  federation: z.string().optional(),
  sex: z.string().optional(),
  club: z.string().optional(),
  // Vereinsnummer: never negative (the registration form's rule; club
  // protection groups by it and ignores 0).
  clubNumber: z.number().int().min(0, "Club number cannot be negative").optional(),
  // Grade level for school tournaments (Schülerturniere / SSGT). Free-form
  // so "5", "5a", "Q1" are all accepted; only collected when the tournament
  // is flagged as a school tournament.
  klassenstufe: z.string().optional(),
  // Remarks (docs/plans/jonas-swt-overwrite-remarks-age-class.md): the public
  // one shows on the public player list / page and the start lists; the staff
  // one only to the owner, collaborators and admins (never to a read-only
  // arbiter, a player or the public; see `@/lib/player-read-only`).
  publicRemark: z.string().trim().max(PLAYER_REMARK_MAX_LENGTH).optional(),
  staffRemark: z.string().trim().max(PLAYER_REMARK_MAX_LENGTH).optional(),
  pkz: z.string().optional(),
  dwzIndex: z.number().int().optional(),
  kFactor: z.number().int().optional(),
  // WAM group label, trimmed: "A " and "A" are one group; blank = no group.
  group: z.string().trim().max(100).optional(),
  type: z.string().optional(),
  pointsAdd: z.number().min(0).optional(),
  // The player's fixed board, kept in every round (src/lib/pairing/boards.ts); null = none.
  boardNumberPair: z.number().int().min(1).max(9999).nullable().optional(),
  // Edit-only directive, NOT a Player column: explicitly overwrite the frozen
  // ratingNationalAtStart / ratingInternationalAtStart snapshot with the new
  // live values (arbiter corrects a wrong tournament-start rating). Routes
  // must strip it before spreading into Prisma data. Audited.
  refreezeAtStart: z.boolean().optional(),
});

export type PlayerFormValues = z.infer<typeof playerFormSchema>;

/**
 * The remark columns of a validated player body as written: an emptied
 * remark ("" or blanks, trimmed by the schema) is stored as NULL, an omitted
 * one stays untouched (absent key). Spread after the validated body.
 */
export function remarkData(values: { publicRemark?: string; staffRemark?: string }): {
  publicRemark?: string | null;
  staffRemark?: string | null;
} {
  return {
    ...(values.publicRemark !== undefined ? { publicRemark: values.publicRemark || null } : {}),
    ...(values.staffRemark !== undefined ? { staffRemark: values.staffRemark || null } : {}),
  };
}

/**
 * Body of `POST /api/tournaments/[id]/players`: the form plus, once the
 * tournament has started, the rounds the late entrant missed (stored as bye
 * rows, docs/plans/arbiter-flexibility.md Phase 4) and acknowledgements
 * (`acknowledge` / `breakGlass` — FIDE mode). Not columns: the route strips them.
 */
export const playerCreateSchema = playerFormSchema.extend({
  missedRounds: missedRoundsSchema.optional(),
  acknowledge: z.array(z.string()).optional(),
  breakGlass: z.boolean().optional(),
});
export type PlayerCreateValues = z.infer<typeof playerCreateSchema>;

// Move one or more players from a source tournament (the `[id]` in the route)
// into `destinationTournamentId` of the same event, at any time
// (`assertMovable` / `planPlayerMove` from `@/lib/player-move`).
export const movePlayersSchema = z.object({
  destinationTournamentId: z.string().min(1),
  playerIds: z.array(z.string().min(1)).min(1),
  // Target started (docs/plans/arbiter-flexibility.md, Phase 4): the rounds
  // the moved players missed there (bye rows). Acknowledgements of the
  // MOVE_SOURCE_STARTED / MOVE_DEST_STARTED blocks (and FIDE break-glass).
  missedRounds: missedRoundsSchema.optional(),
  acknowledge: z.array(z.string()).optional(),
  breakGlass: z.boolean().optional(),
  // A WAM target: the group the moved players join (F-A5). Without it they
  // arrive without a group (round 1 then answers GROUPS_INCOMPLETE).
  group: z.string().trim().min(1).max(100).optional(),
});

export type MovePlayersValues = z.infer<typeof movePlayersSchema>;

export const playerDefaults: PlayerFormValues = {
  name: "",
  ratingNational: 0,
  ratingInternational: 0,
};

/**
 * Body for `POST /api/tournaments/[id]/players/resort` (MCP `resort_players`).
 * Every field is optional; an empty body re-sorts by rating.
 *
 * - `mode`: RATING (default) or RANDOM (one-off draw, not FIDE-conform).
 * - `confirmSlug`: the publicSlug; required only mid-tournament.
 * - `sortingDisplay`: only with RATING and only before round 1 — sort by this
 *   rating criterion AND persist it as the tournament's `sortingDisplay`
 *   (the pairing engine reads its ratings from that same field).
 */
export const resortBodySchema = z.object({
  // Lenient by contract: an unknown mode has always meant RATING and a
  // non-string slug has always failed the slug check — keep both.
  mode: z.enum(["RATING", "RANDOM"]).optional().catch(undefined),
  confirmSlug: z.string().optional().catch(undefined),
  // New field: strict — a typo must not silently sort by the wrong rating.
  sortingDisplay: sortingDisplaySchema.optional(),
  // FIDE mode: confirm revoking it to allow a random draw / post-R1 re-rank.
  breakGlass: z.boolean().optional(),
});
export type ResortBodyValues = z.infer<typeof resortBodySchema>;

/**
 * Body for `PATCH /api/tournaments/[id]/players/seeding` (MCP `set_seeding`):
 * the full KO seeding order as player ids, seed 1 first.
 */
export const seedingSchema = z.object({
  playerIds: z.array(z.string().min(1)).min(2),
});
export type SeedingValues = z.infer<typeof seedingSchema>;

/**
 * Body for `PATCH /api/tournaments/[id]/players/bulk-active`
 * (MCP `set_all_players_active`): toggles `active` on every player.
 */
export const bulkActiveSchema = z.object({
  active: z.boolean(),
});
export type BulkActiveValues = z.infer<typeof bulkActiveSchema>;

/**
 * Body for `POST /api/tournaments/[id]/players/bulk` (MCP `add_players_bulk`).
 */
export const bulkPlayersSchema = z.object({
  players: z.array(playerFormSchema).min(1, "At least one player is required"),
  // Once the tournament started: the rounds every imported late entrant
  // missed (docs/plans/arbiter-flexibility.md, Phase 4).
  missedRounds: missedRoundsSchema.optional(),
  acknowledge: z.array(z.string()).optional(),
  breakGlass: z.boolean().optional(),
});
export type BulkPlayersValues = z.infer<typeof bulkPlayersSchema>;

/**
 * Body for `PATCH /api/tournaments/[id]/players/[playerId]` (MCP
 * `patch_player`): partial quick-edit of the three toggles the player list
 * edits inline. `group` / `subgroupId` accept `null` to unassign. At least one
 * field must be present — the route answers 400 `validationFailed` for an
 * empty patch. Unknown keys are stripped.
 */
export const playerPatchSchema = z.object({
  active: z.boolean().optional(),
  // WAM group label, trimmed; blank = no group (stored as NULL).
  group: z
    .string()
    .trim()
    .max(100)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  subgroupId: z.string().nullable().optional(),
  // Accepted explained blocks: PLAYER_ACTIVE_ELSEWHERE (reinstating a row a
  // move withdrew while the person is active in another tournament of the event).
  acknowledge: z.array(z.string()).optional(),
});
export type PlayerPatchValues = z.infer<typeof playerPatchSchema>;
