import { consumeRateLimit } from "@/lib/rate-limit";

/**
 * Shared per-IP throttle for the anonymous DWZ-archive routes — same limiter
 * and window as `/api/public/dwz/search`, just one bucket per route family so
 * a tournament listing spree can't starve the player lookups.
 */

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

export interface ArchiveRateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function clientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

export async function checkArchiveRateLimit(
  request: Request,
  bucket: string,
): Promise<ArchiveRateLimitResult> {
  const rl = await consumeRateLimit(
    `dwz-archive-${bucket}:${clientIp(request)}`,
    RATE_LIMIT_MAX,
    RATE_LIMIT_WINDOW_MS,
  );
  return {
    allowed: rl.allowed,
    retryAfterSeconds: Math.ceil(rl.retryAfterMs / 1000),
  };
}
