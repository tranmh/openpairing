/**
 * Access slip codes (docs/plans/offline-single-binary.md, Phase 4 C, "Phase 4
 * threat model"): 8 characters of Crockford base32 shown as `XXXX-XXXX` —
 * 2^40 ≈ 1.1 × 10^12 codes, typable from paper, no 0/O, 1/I/L, U ambiguity
 * (typed O reads 0, I and L read 1). Stored only as a keyed hash
 * (HMAC-SHA-256 under the server's secret): a database copy does not give the
 * codes away, and the lookup by the hash's unique index tells a timing
 * observer nothing about a code without the key. Pure apart from the
 * random source and the secret read.
 */
import crypto from "node:crypto";

export const SLIP_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const SLIP_CODE_LENGTH = 8;
/** The prefix of a slip row's `MagicLinkToken.tokenHash`: tells it from the single-use walk-in links (plain SHA-256 hex). */
export const SLIP_HASH_PREFIX = "slip:";

/** A new code: 8 symbols from 5 random bits each (40 bits, no modulo bias). */
export function generateSlipCode(random: (n: number) => Buffer = crypto.randomBytes): string {
  const bytes = random(5);
  // 40 bits, read 5 at a time from the most significant end.
  let out = "";
  for (let i = 0; i < SLIP_CODE_LENGTH; i += 1) {
    let v = 0;
    for (let k = 0; k < 5; k += 1) {
      const bit = i * 5 + k;
      v = (v << 1) | ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1);
    }
    out += SLIP_ALPHABET[v];
  }
  return out;
}

/** `ABCD-EFGH` for print. */
export function formatSlipCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * What a person typed → the canonical 8 symbols, or null. Case, spaces and
 * dashes do not matter; O → 0, I / L → 1 (Crockford).
 */
export function normalizeSlipCode(input: string): string | null {
  if (typeof input !== "string" || input.length > 40) return null;
  const s = input
    .toUpperCase()
    .replace(/[\s\-_.]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (s.length !== SLIP_CODE_LENGTH) return null;
  for (const ch of s) if (!SLIP_ALPHABET.includes(ch)) return null;
  return s;
}

function slipKey(secret: string): Buffer {
  return crypto.createHmac("sha256", secret).update("openpairing access slip v1").digest();
}

/** The stored hash of a canonical code, bound to its tournament. */
export function slipCodeHash(code: string, tournamentId: string, secret: string): string {
  const mac = crypto.createHmac("sha256", slipKey(secret)).update(`${tournamentId}:${code}`).digest("hex");
  return `${SLIP_HASH_PREFIX}${mac}`;
}

/** The server's secret (Auth.js's), or an error: no slip without it. */
export function slipSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env.AUTH_SECRET ?? env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET (or NEXTAUTH_SECRET) is not configured — access slips cannot be issued or checked");
  return secret;
}

/** The path a slip's QR code opens; the code travels in the fragment (never sent to a server, never logged). */
export function slipAccessPath(slugOrId: string, code?: string): string {
  const base = `/public/tournaments/${encodeURIComponent(slugOrId)}/portal/access`;
  return code ? `${base}#code=${formatSlipCode(code)}` : base;
}
