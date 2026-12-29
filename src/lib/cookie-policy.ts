/**
 * The attributes of the app's own cookies (session, portal, access slip):
 * `Secure` and the `__Secure-` session-cookie prefix in production on the
 * hosted site, as before; never in the offline binary, which speaks plain
 * http on loopback and on the venue network (docs/plans/offline-single-
 * binary.md, Phase 4 B — a browser drops a `Secure` cookie on http).
 * One seam for every cookie writer.
 */
export { cookiesSecure, sessionCookieName } from "@/lib/offline/profile";
