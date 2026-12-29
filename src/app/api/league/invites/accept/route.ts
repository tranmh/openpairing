import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getTranslations } from "next-intl/server";
import { isUniqueViolation, parseBody, route } from "@/lib/api/route";
import { resolveApiSession } from "@/lib/api-token/session";
import { sessionPredatesConfirmation, tournamentCheckoutRefusal } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { emailEquals, sameEmail } from "@/lib/email/address";
import { leagueInviteRefusal, leagueInviteTokenHash } from "@/lib/invite-token";
import {
  INVITE_SELECT,
  InviteTakenError,
  acceptLeagueInviteWithAccount,
  inviteTargetView,
  addressConfirmed,
  isInvitedAddress,
  maskEmail,
} from "@/lib/league/officials";
import { afterInviteAccepted } from "@/lib/league/officials-route";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/legacy-archive/rate-limit";
import { inviteAcceptSchema } from "@/lib/validations/league-officials";

/** Acceptances an address may try per 15 minutes (as the registration: a password guess costs one). */
const ACCEPT_MAX = 10;
const ACCEPT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Accept an invitation to become a team official / club admin (Phase 5).
 * The token (from the mail) is looked up by its hash; refused when unknown
 * (404 inviteNotFound), revoked or used (410), or expired (410).
 *
 * The invitation is bound to the invited address (Phase 5 review M7):
 * - Signed in (cookie session): the grant goes to that account when its
 *   address is the invited one (normalized); another account is refused
 *   (403 inviteOtherAccount, naming the invited address masked and the
 *   account in use — the inviter can invite that account's address instead).
 * - Not signed in, an account of the invited address exists: 409
 *   inviteSignInFirst — sign in, then accept (the password is never set
 *   through an invitation).
 * - Final review M2: into an existing password account only once its address
 *   is confirmed (`addressConfirmed`: a password reset through the mailed
 *   link, or an account made through an invitation; 409
 *   inviteConfirmAddress), by a session signed in after that confirmation
 *   (401 officialSessionStale). Registration verifies no address, so an
 *   account of the invited address may be someone else's, still signed in.
 * - Not signed in, no account: `account` (name, the invited address,
 *   password) creates a PLAYER account of that address (400
 *   inviteAccountMissing without it, 400 inviteEmailMismatch for another
 *   address), in the transaction that stamps the invitation (review m6: a lost
 *   race leaves no account). No global role is given or changed.
 *
 * A team invitation of a division checked out to the offline app waits for
 * the check-in (409 TOURNAMENT_CHECKED_OUT, review m2).
 *
 * Single use: the invitation is stamped on the condition that it is still
 * open (two acceptances at once: one wins, the other gets 410 inviteUsed).
 * After the commit: an audit row with the accepting user, one mail to the
 * inviter, and — for a new account — the admins' "new user" notice.
 * Cookie-only (COOKIE_ONLY_ROUTES): an API token cannot accept invitations.
 */
export const POST = route("POST /api/league/invites/accept", { ns: "common" }, async (request) => {
  const tL = await getTranslations("leagueApi");
  // An API token is refused before anything about the invitation is looked
  // up (cookie-only: a token never creates or links an account).
  const resolved = await resolveApiSession();
  if (resolved.kind === "denied") {
    const te = await getTranslations("apiError");
    return NextResponse.json({ error: te(resolved.errorKey) }, { status: resolved.status });
  }
  const rl = await consumeRateLimit(`league-invite-accept:${clientIp(request)}`, ACCEPT_MAX, ACCEPT_WINDOW_MS);
  if (!rl.allowed) return NextResponse.json({ error: tL("officials.inviteRateLimited"), code: "inviteRateLimited" }, { status: 429 });
  const body = await parseBody(request, inviteAcceptSchema, { ns: "common", key: "validationFailed" });
  const now = new Date();
  const invite = await db.leagueInvite.findUnique({ where: { tokenHash: leagueInviteTokenHash(body.token) }, select: INVITE_SELECT });
  const refusal = leagueInviteRefusal(invite, now);
  if (refusal) return NextResponse.json({ error: tL(`officials.${refusal}`), code: refusal }, { status: refusal === "inviteNotFound" ? 404 : 410 });
  const target = await inviteTargetView(invite!);
  if (!target) return NextResponse.json({ error: tL("officials.inviteNotFound"), code: "inviteNotFound" }, { status: 404 });
  if (target.kind === "team") {
    // Review m2: nobody changes a checked-out division's officials online —
    // the acceptance waits for the check-in (the invitation stays open).
    const division = await db.tournament.findUnique({
      where: { id: target.division.id },
      select: { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true },
    });
    const refused = division && (await tournamentCheckoutRefusal(target.division.id, division));
    if (refused) return refused;
  }

  const sessionUserId = resolved.kind === "session" && resolved.authKind === "cookie" ? (resolved.session.user?.id ?? null) : null;
  let accepted: { userId: string; created: boolean };
  try {
    if (sessionUserId) {
      const account = await db.user.findUnique({ where: { id: sessionUserId }, select: { email: true, passwordHash: true, addressConfirmedAt: true } });
      if (!isInvitedAddress(invite!, account?.email)) {
        const invited = maskEmail(invite!.email);
        const accountEmail = account?.email ?? "";
        return NextResponse.json(
          { error: tL("officials.inviteOtherAccount", { invited, account: accountEmail }), code: "inviteOtherAccount", invited, account: accountEmail },
          { status: 403 },
        );
      }
      // Final review M2: a password account whose address was never confirmed
      // may have been registered by someone else, who may still be signed in
      // — the grant would be theirs too. Confirm first (a password reset
      // through the mailed link ends every older session's league grants),
      // then sign in again.
      if (account && !addressConfirmed(account)) {
        return NextResponse.json({ error: tL("officials.inviteConfirmAddress"), code: "inviteConfirmAddress" }, { status: 409 });
      }
      if (sessionPredatesConfirmation(resolved.kind === "session" ? resolved.session : null, account?.addressConfirmedAt)) {
        return NextResponse.json({ error: tL("officials.sessionStale"), code: "officialSessionStale" }, { status: 401 });
      }
      accepted = await acceptLeagueInviteWithAccount(invite!, { userId: sessionUserId }, now);
    } else {
      const existing = await db.user.findFirst({ where: { email: emailEquals(invite!.email) }, select: { id: true, passwordHash: true, addressConfirmedAt: true } });
      if (existing && !addressConfirmed(existing)) {
        return NextResponse.json({ error: tL("officials.inviteConfirmAddress"), code: "inviteConfirmAddress" }, { status: 409 });
      }
      if (existing) return NextResponse.json({ error: tL("officials.inviteSignInFirst"), code: "inviteSignInFirst" }, { status: 409 });
      if (!body.account) return NextResponse.json({ error: tL("officials.inviteAccountMissing"), code: "inviteAccountMissing" }, { status: 400 });
      if (!sameEmail(body.account.email, invite!.email)) {
        const invited = maskEmail(invite!.email);
        return NextResponse.json({ error: tL("officials.inviteEmailMismatch", { invited }), code: "inviteEmailMismatch", invited }, { status: 400 });
      }
      const passwordHash = await bcrypt.hash(body.account.password, 12);
      accepted = await acceptLeagueInviteWithAccount(invite!, { account: { name: body.account.name, passwordHash } }, now);
    }
  } catch (err) {
    if (err instanceof InviteTakenError) return NextResponse.json({ error: tL("officials.inviteUsed"), code: "inviteUsed" }, { status: 410 });
    if (isUniqueViolation(err)) return NextResponse.json({ error: tL("officials.inviteSignInFirst"), code: "inviteSignInFirst" }, { status: 409 });
    throw err;
  }
  await afterInviteAccepted({ invite: invite!, target, userId: accepted.userId, created: accepted.created });
  return NextResponse.json({ ok: true, created: accepted.created, target });
});
