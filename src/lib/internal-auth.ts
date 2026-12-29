import { verifyInviteToken } from "@/lib/invite-token";

/**
 * Bearer-token check for the server-to-server routes under
 * `/api/internal/*`, which are called by shell scripts (db-backup.sh,
 * elo_fetch.sh) and therefore cannot use the session cookie.
 *
 * Fails closed when the secret env var is unset or empty, so a deploy that
 * forgot the variable rejects every request instead of accepting any.
 */
export function verifyInternalBearer(
  req: Request,
  envVar: "BACKUP_STATUS_SECRET" | "FIDE_IMPORT_SECRET",
): boolean {
  const expected = process.env[envVar];
  if (!expected) return false;
  const header = req.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  if (provided.length === 0) return false;
  // Timing-safe comparison — same convention as invite-token/portal-auth/qr;
  // a plain `===` short-circuits on the first mismatched byte and leaks how
  // much of a guess is correct via response latency (BUG-024).
  return verifyInviteToken(provided, expected);
}
