import { z } from "zod";
import { isContactEmail } from "./email";

const inviteEmail = z.string().trim().min(3).max(254).refine(isContactEmail, { message: "Invalid email address" });

/**
 * Bodies of the captain and club account routes (team leagues, Phase 5;
 * src/lib/league/officials.ts): an invitation of a team official or a club
 * admin, and the acceptance of an invitation (with a new account's name and
 * password when the invited address has none).
 */

export const teamOfficialInviteSchema = z.object({
  email: inviteEmail,
  role: z.enum(["CAPTAIN", "DEPUTY", "MAIL_RECIPIENT"]),
});
export type TeamOfficialInvite = z.infer<typeof teamOfficialInviteSchema>;

export const clubOfficialInviteSchema = z.object({
  email: inviteEmail,
  role: z.enum(["CLUB_ADMIN"]).default("CLUB_ADMIN"),
});
export type ClubOfficialInvite = z.infer<typeof clubOfficialInviteSchema>;

/**
 * The rules of the register form: a name, the invited address (Phase 5
 * review M7: the account is bound to it — the page shows it masked, the
 * person types it), a password of 8..128 characters.
 */
export const inviteAccountSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: inviteEmail,
  password: z.string().min(8).max(128),
});

export const inviteAcceptSchema = z.object({
  token: z.string().min(16).max(256),
  /** Only without a signed-in account and without an account of the invited address. */
  account: inviteAccountSchema.optional(),
});
export type InviteAccept = z.infer<typeof inviteAcceptSchema>;
