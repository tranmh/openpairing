/**
 * The club admins panel of the club directory page
 * (`/league/clubs/[id]`, dashboard; team leagues Phase 6 item 7): who sees
 * it and how — the same rule as the club officials routes
 * (`requireClubAdminsManager`, src/lib/league/officials-route.ts):
 *
 * - a CLUB_ADMIN of the club and the admin tier manage the club's admins;
 * - a creator who is no CLUB_ADMIN (a club from before the creator became its
 *   first admin, or one removed since) gets a note: club admins are appointed
 *   by the club's admins or an administrator (403 `clubAdminsByAdmins`);
 * - everyone else (another organizer reading the directory): no panel — the
 *   routes give them no list of the club's admins either (names and
 *   addresses are the club's business).
 */
import { canManageTournaments, isAdminTier } from "@/lib/roles";

/** `manage`: the officials panel; `creatorNote`: the note for the club's creator; `hidden`. */
export type ClubAdminsPanelMode = "manage" | "creatorNote" | "hidden";

export interface ClubAdminsPanelInput {
  role: string;
  userId: string;
  club: { createdById: string };
  /** The viewer is a CLUB_ADMIN of this club. */
  isClubAdmin: boolean;
}

/** Pure: the panel the viewer gets (see the module comment). */
export function clubAdminsPanelMode(input: ClubAdminsPanelInput): ClubAdminsPanelMode {
  if (input.isClubAdmin) return "manage";
  if (!canManageTournaments(input.role)) return "hidden";
  if (isAdminTier(input.role)) return "manage";
  return input.userId === input.club.createdById ? "creatorNote" : "hidden";
}
