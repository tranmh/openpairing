// Personal API tokens (docs/plans/mcp-full-surface.md Part A2). Pure helpers:
// generation, hashing, shape check, status. Only the sha256 hash is stored on
// ApiToken.tokenHash; the plaintext is shown to the user exactly once at
// creation. Same scheme as src/lib/broadcast/ingest-token.ts.

import crypto from "crypto";
import { API_TOKEN_PREFIX } from "./constants";

// Node-free constants + tokenStatus live in ./constants (client-safe); they
// are re-exported here so existing server-side imports keep working.
export {
  API_TOKEN_PREFIX,
  API_TOKEN_REGEX,
  MAX_ACTIVE_TOKENS_PER_USER,
  MAX_EXPIRY_DAYS,
  looksLikeApiToken,
  tokenStatus,
  type ApiTokenStatus,
} from "./constants";

const TOKEN_BYTES = 32;
/** Hex chars of the secret kept in the display prefix ("opk_a1b2c3"). */
const DISPLAY_PREFIX_HEX_CHARS = 6;

export interface GeneratedApiToken {
  /** Full bearer token — returned to the user once, never persisted. */
  plaintext: string;
  /** sha256 hex of `plaintext`, stored in ApiToken.tokenHash. */
  hash: string;
  /** Short, non-secret display prefix, stored in ApiToken.tokenPrefix. */
  prefix: string;
}

export function hashApiToken(plaintext: string): string {
  return crypto.createHash("sha256").update(plaintext).digest("hex");
}

export function apiTokenDisplayPrefix(plaintext: string): string {
  return plaintext.slice(0, API_TOKEN_PREFIX.length + DISPLAY_PREFIX_HEX_CHARS);
}

export function generateApiToken(): GeneratedApiToken {
  const plaintext = API_TOKEN_PREFIX + crypto.randomBytes(TOKEN_BYTES).toString("hex");
  return {
    plaintext,
    hash: hashApiToken(plaintext),
    prefix: apiTokenDisplayPrefix(plaintext),
  };
}
