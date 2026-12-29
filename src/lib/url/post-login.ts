/**
 * Where to send a user after (or instead of) the login form.
 *
 * `next` is the conventional query param (`/login?next=/me`) — the proxy's
 * auth redirect and several pages already emit it. It is attacker-
 * controllable, so only same-origin, path-only values are honoured: an open
 * redirect after sign-in would let a crafted link bounce a freshly
 * authenticated victim offsite.
 */

/** Returns `raw` when it is a safe same-origin path, else `null`. */
export function safeRedirectPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  // Path-only, single leading slash. Rejects "//host" (protocol-relative),
  // "/\host" and "\host" (browsers normalise "\" to "/"), absolute URLs and
  // pseudo-schemes like "javascript:".
  if (!raw.startsWith("/")) return null;
  if (raw.startsWith("//") || raw.startsWith("/\\") || raw.includes("\\")) {
    return null;
  }
  // ASCII tab / newline (and other control characters): the URL parser
  // strips tab, CR and LF, so "/\t/evil.example" (`?next=/%09/evil.example`)
  // would become the protocol-relative "//evil.example" — an open redirect.
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  // Dot segments: "/.//evil.example" and "/..//evil.example" resolve to the
  // path "//evil.example" — harmless as a relative Location, but any layer
  // that re-emits the resolved pathname turns it into a protocol-relative
  // redirect. Refuse a value whose resolved path starts with "//".
  if (new URL(raw, "https://placeholder.invalid").pathname.startsWith("//")) return null;
  // Never bounce back into the login page itself (loop / nested next=).
  if (raw === "/login" || raw.startsWith("/login?") || raw.startsWith("/login/") || raw.startsWith("/login#")) {
    return null;
  }
  return raw;
}

/** The role's landing page — mirrors the historical post-login branching. */
export function roleHomePath(role: string | null | undefined): string {
  if (role === "ADMIN" || role === "SUPER_ADMIN") return "/admin";
  if (role === "PLAYER") return "/me";
  return "/tournaments";
}

/** A safe `next` wins; otherwise the role's landing page. */
export function postLoginPath(
  role: string | null | undefined,
  next: string | null | undefined,
): string {
  return safeRedirectPath(next) ?? roleHomePath(role);
}
