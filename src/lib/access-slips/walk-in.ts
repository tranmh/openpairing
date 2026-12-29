/**
 * The walk-in link's token exchange (docs/plans/offline-single-binary.md,
 * findings 80 / 85). The link `…/portal/access?t=<token>` (route
 * `tournaments/[id]/walkin-slips`, MCP `issue_walkin_slips`) used to set the
 * portal cookie while the access PAGE rendered — Next.js 16 allows
 * `cookies().set` only in a Route Handler or a Server Function, so the
 * production server answered the error page and the token was used up. The
 * exchange now runs in the route handler
 * `GET /api/public/tournaments/[slugOrId]/portal/walk-in?t=`, which this
 * module decides for; the page forwards a `?t=` it receives there (links
 * printed before keep working).
 *
 * Rules: rate-limited like the slip sign-in (the same counters, per address
 * and per tournament); every failure (malformed, unknown, used, expired,
 * finished tournament, another tournament's link) has ONE answer; the
 * answer is a redirect to a path without the token, with
 * `Referrer-Policy: no-referrer`.
 */
import { verifyWalkInToken } from "@/lib/magic-link";
import { slipAccessPath } from "./code";
import { recordSlipFailure, slipAttemptGate } from "./sign-in";

/** `generateToken()`: 48 random bytes as hex. Anything else is refused before a database read. */
export const WALK_IN_TOKEN_RE = /^[0-9a-f]{96}$/;

export type WalkInOutcome = { ok: true; playerId: string } | { ok: false; reason: "invalid" } | { ok: false; reason: "limited"; retryAfterSeconds: number };

/** The query value the access page reads to explain a failed link. */
export const WALK_IN_QUERY = "walkIn";

/** Where the browser goes next (pure): the clean portal, or the access page with the one explanation. */
export function walkInRedirectPath(slugOrId: string, outcome: WalkInOutcome): string {
  const portal = `/public/tournaments/${encodeURIComponent(slugOrId)}/portal`;
  if (outcome.ok) return portal;
  return `${slipAccessPath(slugOrId)}?${WALK_IN_QUERY}=${outcome.reason}`;
}

/** The address of the exchange route a `?t=` of the access page is forwarded to (pure). */
export function walkInExchangePath(slugOrId: string, token: string): string {
  return `/api/public/tournaments/${encodeURIComponent(slugOrId)}/portal/walk-in?t=${encodeURIComponent(token)}`;
}

/** Checks the limits, then the token (used up on success, as before). Does not set the cookie. */
export async function exchangeWalkInToken(input: { tournamentId: string; token: string | null; address: string }): Promise<WalkInOutcome> {
  const wait = await slipAttemptGate(input.address, input.tournamentId);
  if (wait !== null) return { ok: false, reason: "limited", retryAfterSeconds: wait };
  const token = input.token?.trim().toLowerCase() ?? "";
  const result = WALK_IN_TOKEN_RE.test(token) ? await verifyWalkInToken(token, { tournamentId: input.tournamentId }) : null;
  if (!result) {
    await recordSlipFailure(input.address, input.tournamentId);
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, playerId: result.playerId };
}
