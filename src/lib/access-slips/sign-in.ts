/**
 * The slip sign-in's rate limits (docs/plans/offline-single-binary.md, Phase 4
 * C, numbers in `policy.ts`): attempts per address, failures per address
 * (lockout) and per tournament. The address is the request's
 * `x-forwarded-for` — in the offline binary the socket's own peer for every
 * other device (the peer stamp drops what such a client sends), on the hosted
 * site the proxy's.
 */
import { consumeRateLimit, isRateLimited } from "@/lib/rate-limit";
import { SLIP_LIMITS } from "./policy";

export function requestAddress(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

/** null = may try; else the seconds to wait. Counts the attempt. */
export async function slipAttemptGate(address: string, tournamentId: string): Promise<number | null> {
  const l = SLIP_LIMITS;
  for (const [key, lim] of [
    [`slip-fail:${address}`, l.failuresPerAddress],
    [`slip-fail-t:${tournamentId}`, l.failuresPerTournament],
  ] as const) {
    const r = await isRateLimited(key, lim.max, lim.windowMs);
    if (r.limited) return Math.max(1, Math.ceil(r.retryAfterMs / 1000));
  }
  const a = await consumeRateLimit(`slip-try:${address}`, l.attemptsPerAddress.max, l.attemptsPerAddress.windowMs);
  return a.allowed ? null : Math.max(1, Math.ceil(a.retryAfterMs / 1000));
}

/** Counts a failed attempt against the address and the tournament. */
export async function recordSlipFailure(address: string, tournamentId: string): Promise<void> {
  const l = SLIP_LIMITS;
  await consumeRateLimit(`slip-fail:${address}`, l.failuresPerAddress.max, l.failuresPerAddress.windowMs);
  await consumeRateLimit(`slip-fail-t:${tournamentId}`, l.failuresPerTournament.max, l.failuresPerTournament.windowMs);
}
