/**
 * Classifier for vulnerability-scanner probe paths.
 *
 * Bots constantly probe public hosts for other people's software — PHP apps
 * (Joomla `/index.php?option=com_…`, WordPress `/wp-login.php`), exposed
 * secrets (`/.env`, `/.git/config`), admin panels (`/phpmyadmin`), and so on.
 * None of these can ever be a real route here (Next.js app, no PHP/ASP/JSP),
 * so the proxy answers them with an immediate 404 instead of letting them
 * reach the App Router — where a probe POST would otherwise be interpreted as
 * a Server Action invocation and blow up as a fake 5xx.
 *
 * Keep this list conservative: only patterns that are impossible as
 * application paths. Tournament slugs etc. may contain arbitrary words, so
 * matching is by full path segment / extension, never by substring.
 */

/** Server-tech file extensions this app can never serve. */
const PROBE_EXTENSION_RE = /\.(?:php\d?|asp|aspx|jsp|jspx|cgi|cfm)$/i;

/** Path segments that only appear in probes for other people's software. */
const PROBE_SEGMENTS = new Set([
  "wp-admin",
  "wp-content",
  "wp-includes",
  "wp-login",
  "wordpress",
  "xmlrpc",
  "phpmyadmin",
  "cgi-bin",
]);

/** Dot-segments that are legitimate (RFC 8615 well-known URIs). */
const ALLOWED_DOT_SEGMENTS = new Set([".well-known"]);

/**
 * True when `pathname` is a vulnerability-scanner probe that can never match
 * a real route. Callers should answer such requests with a plain 404.
 */
export function isScannerProbePath(pathname: string): boolean {
  if (PROBE_EXTENSION_RE.test(pathname)) return true;

  for (const rawSegment of pathname.split("/")) {
    if (!rawSegment) continue;
    const segment = rawSegment.toLowerCase();
    if (PROBE_SEGMENTS.has(segment)) return true;
    // Hidden files/directories (/.env, /.git, /.aws, /.htaccess, /.DS_Store …)
    // are never served by this app.
    if (segment.startsWith(".") && !ALLOWED_DOT_SEGMENTS.has(segment)) return true;
  }

  return false;
}
