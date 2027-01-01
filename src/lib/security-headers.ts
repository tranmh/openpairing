/**
 * Baseline security response headers applied to every route via
 * `next.config.ts` `headers()`.
 *
 * The CSP is intentionally pragmatic for Next 16:
 * - `'unsafe-inline'` on `script-src`/`style-src` accommodates Next's inlined
 *   bootstrap and Tailwind v4 runtime styles. Tightening this with per-request
 *   nonces is a follow-up.
 * - `frame-src https:` is required so the kiosk's external-URL view
 *   (`src/components/kiosk/views/external-url-view.tsx`) can iframe arbitrary
 *   HTTPS pages a venue chooses to display.
 * - `img-src` includes `data:` for inline SVGs/icons and `https:` for
 *   tournament-logo URLs and rating-list provider assets.
 *
 * Exported as a plain array (not a function) so it can be unit-tested
 * deterministically without bootstrapping the Next config pipeline.
 */
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' https:",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

export const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
] as const;

export type SecurityHeader = (typeof securityHeaders)[number];
