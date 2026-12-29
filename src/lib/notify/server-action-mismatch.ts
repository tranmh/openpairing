/**
 * Classifier for Next.js "Failed to find Server Action" errors.
 *
 * Next throws this when a POST arrives whose Server Action id doesn't exist
 * in the running build. Both causes are client-side, not server bugs:
 *
 * - Deployment skew: a tab loaded before a deploy posts an action id from the
 *   previous build (https://nextjs.org/docs/messages/failed-to-find-server-action).
 * - Vulnerability scanners: bots POST to arbitrary page paths (e.g. Joomla /
 *   WordPress probes against /index.php); the App Router treats any page POST
 *   as an action invocation and fails the id lookup. The proxy already 404s
 *   the known probe shapes (see `scanner-paths.ts`) — this classifier is the
 *   backstop for POSTs that slip past it.
 *
 * Either way the admin should not be paged; there is nothing to fix on the
 * server. Matched by message (the error is a plain `Error` with no stable
 * code), walking the `cause` chain like `isBenignResponseStreamError`.
 */

const SERVER_ACTION_MISMATCH_RE = /Failed to find Server Action/;

interface ErrorLike {
  message?: unknown;
  cause?: unknown;
}

/**
 * True when `error` (or anything in its `cause` chain) is Next's
 * failed-to-find-server-action error. Such errors are client-caused and
 * should not be reported as server 5xx.
 */
export function isServerActionMismatchError(error: unknown): boolean {
  let current: unknown = error;
  const seen = new Set<unknown>();

  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const e = current as ErrorLike;
    if (typeof e.message === "string" && SERVER_ACTION_MISMATCH_RE.test(e.message)) {
      return true;
    }
    current = e.cause;
  }

  return false;
}
