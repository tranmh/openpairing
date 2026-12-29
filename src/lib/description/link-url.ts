/**
 * Normalizes a URL entered in the description editor's link prompt so that it
 * produces a working absolute link once stored and rendered.
 *
 * The editor previously passed the raw prompt value straight to Tiptap's
 * `setLink({ href })`. A bare domain like `example.com` then became a
 * *relative* href that `sanitize-html` keeps verbatim — so the rendered link
 * resolved under the tournament page path and was broken. This helper upgrades
 * such input to an absolute `https://` (or `mailto:`) URL and rejects dangerous
 * schemes.
 *
 * Returns the normalized URL, or `null` when the input is empty or unsafe (the
 * caller should then unset the link rather than apply a broken/unsafe href).
 */

/** Schemes the description sanitizer (`sanitize.ts`) allows on `<a href>`. */
const ALLOWED_SCHEME = /^(https?|mailto):/i;

/** Anything with a scheme we explicitly refuse (covers js:, data:, vbscript:, …). */
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * A bare host with a port and no scheme (`example.com:8080/x`,
 * `localhost:3000`): the colon is the port's, not a scheme's. The host needs
 * a dot or is `localhost`, so a scheme with a number (`tel:123`) is not one.
 */
const BARE_HOST_WITH_PORT = /^(?:localhost|[a-z0-9-]+(?:\.[a-z0-9-]+)+):\d{1,5}(?:[/?#]|$)/i;

/** A plain `local@host.tld` email with no scheme. */
const BARE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeLinkUrl(input: string): string | null {
  const url = input.trim();
  if (url === "") return null;

  // In-page anchor (`#section`) → keep verbatim; it resolves against the
  // current page and must not be upgraded to an absolute URL.
  if (url.startsWith("#")) return url;

  // Protocol-relative (`//host/...`) → https.
  if (url.startsWith("//")) return `https:${url}`;

  // A bare host with a port ("example.com:8080") is no scheme: https.
  if (BARE_HOST_WITH_PORT.test(url)) return `https://${url}`;

  // Already has a scheme: keep only the safe ones, reject everything else.
  if (HAS_SCHEME.test(url)) {
    return ALLOWED_SCHEME.test(url) ? url : null;
  }

  // No scheme: a bare email becomes mailto:, otherwise default to https.
  if (BARE_EMAIL.test(url)) return `mailto:${url}`;
  return `https://${url}`;
}
