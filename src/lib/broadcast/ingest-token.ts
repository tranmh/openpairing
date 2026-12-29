// Venue-relay ingest tokens for LIVECHESS sources (Part B2). The relay
// authenticates to POST /api/tournaments/[id]/broadcast/ingest with this
// token; only its sha256 hash is stored on BroadcastSource.ingestToken, and
// the plaintext is shown to the arbiter exactly once (at create/regenerate).
// Same scheme as magic-link tokens.

import crypto from "crypto";

const TOKEN_BYTES = 32;

export function generateIngestToken(): string {
  return crypto.randomBytes(TOKEN_BYTES).toString("hex");
}

export function hashIngestToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
