import { NextResponse } from "next/server";
import type { NotifyCategory } from "@/lib/notify/categories";
import { notifyAdmin } from "@/lib/notify/notify-admin";

export interface ErrorResponseContext {
  /** Route path identifier, e.g. "POST /api/tournaments/:id/players". Required for sane fingerprints. */
  route: string;
  userId?: string;
  /** Free-form structured details for the alert email body. Don't put secrets here. */
  details?: unknown;
  /** Underlying error to forward into the alert body. */
  error?: unknown;
  /**
   * Override the alert category. Use when the caller has more context than the
   * status code carries — e.g. a 500 from a TRF import is more usefully tagged
   * IMPORT_FAILED than the generic HTTP_5XX. Ignored when the status doesn't
   * trigger a notification at all.
   */
  category?: NotifyCategory;
  /**
   * Override the dedup fingerprint key. Defaults to `${route}|${status}|${errorClass}`.
   */
  fingerprintKey?: string;
}

/**
 * Boundary error carrying an HTTP status and an i18n key instead of a
 * user-facing message. Business logic in `src/lib/` throws it; API routes
 * catch it and serialize `{ error: t(i18nKey), code? }` with the status —
 * the translation happens at the route, where the request locale is known.
 *
 * `code` is a machine-readable discriminator (e.g. `FIDE_MODE_LOCKED`) that
 * clients use to distinguish "show a special dialog" errors from generic
 * failures without string-matching localized text.
 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly i18nKey: string,
    public readonly code?: string,
    public readonly details?: unknown,
  ) {
    super(i18nKey);
    this.name = "ApiError";
  }
}

const NOTIFY_4XX_STATUSES = new Set([403, 409, 413]);

function shouldNotify(status: number): boolean {
  return status >= 500 || NOTIFY_4XX_STATUSES.has(status);
}

function defaultCategory(status: number): NotifyCategory {
  return status >= 500 ? "HTTP_5XX" : "HTTP_4XX";
}

/**
 * Build a JSON error response and, for monitored statuses, fire an admin alert.
 *
 * Statuses that trigger an alert: 5xx (any) and 4xx in {403, 409, 413}. Other 4xx
 * (validation, auth, not-found) are returned without notification — they are
 * normal traffic and would drown the admin's inbox.
 *
 * The notifyAdmin call is fire-and-forget (`void`) so HTTP latency is unaffected.
 *
 * Callers that already know the failure class (import, cron, …) can pass
 * `category` to override the default and `fingerprintKey` to control dedup
 * grouping. This is how we avoid double-notification: routes that previously
 * called notifyAdmin twice now go through this single helper.
 */
export function errorResponse(
  status: number,
  message: string,
  ctx: ErrorResponseContext,
): NextResponse {
  notifyErrorResponse(status, ctx);
  return NextResponse.json({ error: message }, { status });
}

/**
 * The alert step of `errorResponse` on its own, for a site that must keep a
 * body other than `{ error }` (e.g. the round-generation prelude's
 * `{ code, error }` 500s). Same statuses, category and fingerprint as
 * `errorResponse`; call it only for a 5xx — route 4xx answers never alert.
 */
export function notifyErrorResponse(status: number, ctx: ErrorResponseContext): void {
  if (!shouldNotify(status)) return;
  const cat = ctx.category ?? defaultCategory(status);
  const fp =
    ctx.fingerprintKey ??
    `${ctx.route}|${status}|${extractErrorClass(ctx.error)}`;
  void notifyAdmin({
    category: cat,
    fingerprintKey: fp,
    error: ctx.error,
    context: {
      route: ctx.route,
      status,
      userId: ctx.userId,
      details: ctx.details,
    },
  });
}

function extractErrorClass(err: unknown): string {
  if (err instanceof Error) return err.name || "Error";
  if (err === undefined || err === null) return "none";
  return typeof err;
}
