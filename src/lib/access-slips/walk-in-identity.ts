/**
 * The walk-in cookie as an identity (finding 91,
 * docs/plans/offline-single-binary.md, Phase 5).
 *
 * The walk-in link (`walk-in.ts`) is issued together with the player's
 * access slip; the exchange binds the walk-in cookie to that slip's row id.
 * A bound cookie speaks for its player only while that slip is usable —
 * re-checked on every read like the slip session (`session.ts`), so a
 * re-issue (new row) or a revoke (row deleted) ends it at once, instead of
 * after the cookie's 24 hours. Applied by `getPortalPlayerId` (`portal-auth.ts`),
 * so every reader — online play, the personal report, the highlight routes —
 * gets it; and by online play's open streams (`online/visitor.ts`).
 *
 * A cookie without a slip binding (a link issued when the player had no
 * usable slip; cookies written before this change — the walk-in link was
 * broken on production builds until finding 85, so none are expected)
 * keeps its earlier meaning: its player, for its 24 hours.
 */
import { findSlipById } from "./store";

export interface WalkInCookie {
  playerId: string;
  slipId: string | null;
}

/** The player a walk-in cookie still speaks for, or null (its slip re-issued, revoked, expired, unusable). */
export async function walkInCookiePlayer(cookie: WalkInCookie | null, tournamentId: string, now = new Date()): Promise<string | null> {
  if (!cookie) return null;
  if (!cookie.slipId) return cookie.playerId;
  const slip = await findSlipById(cookie.slipId, tournamentId, now);
  return slip && slip.playerId === cookie.playerId ? cookie.playerId : null;
}
