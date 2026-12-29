/**
 * The pairing preview's hash and token (docs/plans/arbiter-flexibility.md,
 * Phase 5). Pure: no database, no request.
 *
 * How a previewed plan reaches the commit — the decision, and why:
 *
 * The preview (`POST /rounds?preview=1`) answers the plan inside a signed,
 * compressed token; the commit (`POST /rounds` with `{ previewHash,
 * previewToken }`) verifies the token's signature, recomputes the hash from
 * the plan in it and the inputs as they are NOW, and persists exactly that
 * plan when the two hashes agree. Nothing is re-run:
 *
 * - Recomputing the plan at commit time and comparing hashes was rejected:
 *   it runs the external Swiss engine a second time, and every random draw
 *   (round-robin "random" order, knockout RANDOM seeding, a team round-robin
 *   draw) would come out differently, so a previewed
 *   random round could never be committed.
 * - A server-side stash (in-memory map keyed by hash) was rejected: it is
 *   lost on a restart and invisible to a second instance behind the proxy
 *   (the rate limiter moved into the database for the same reason), and a
 *   database stash would make the preview write — the preview writes nothing.
 * - The token is HMAC-signed with the auth secret, so a client cannot hand
 *   in a plan the server did not make (a plan bypasses the pairing editor's
 *   checks), and it is bound to its hash.
 *
 * The hash covers the plan, the request's options (hand-made round, bracket
 * side, engine, acknowledged blocks) and a digest of every row a generator
 * reads (`loadGenerationInputs`, preview-inputs.ts). Any change between the
 * preview and the commit — a player added or withdrawn, a result entered or
 * changed, a setting changed, a round created — changes the digest, and the
 * commit answers 409 PREVIEW_STALE ("preview again"), writing nothing.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import type { GenerationPlan } from "./plan";

/** What the request asked for besides the tournament: it decides the plan too. */
export interface PreviewOptions {
  /** `?manual=1`: a hand-made round. */
  manual: boolean;
  /** `?bracket=` of a hand-made double-elimination round. */
  bracket: string | null;
  /** `?engine=`: the one-shot Swiss engine. */
  engine: string | null;
  /** Acknowledged blocks (a set: order does not matter). */
  acknowledge: string[];
  /** Regenerate preview: the round and whether hand-made boards are kept. */
  regenerate?: { roundNumber: number; keepPaired: boolean };
}

/** JSON with sorted keys; Dates as ISO strings; `undefined` members dropped. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalize(value));
}

function normalize(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    // Prisma Decimal and similar value objects serialize through toJSON.
    const withJson = value as { toJSON?: () => unknown };
    if (typeof withJson.toJSON === "function") {
      return normalize(withJson.toJSON());
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = normalize(v);
    }
    return out;
  }
  return value;
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/**
 * Row columns that change without changing what a generator would pair: the
 * write timestamps, the broadcast sync counters, a player's portal visits and
 * consents. Everything else of a row counts.
 */
const VOLATILE_COLUMNS = new Set([
  "createdAt",
  "updatedAt",
  "broadcastRevision",
  "lastSyncedAt",
  "firstPortalVisitAt",
  "claimCode",
  "preferredLocale",
  "acceptedRulesVersion",
  "acceptedPrivacyVersion",
]);

function stripRow(row: unknown): unknown {
  if (!row || typeof row !== "object" || Array.isArray(row)) return row;
  return Object.fromEntries(Object.entries(row).filter(([key]) => !VOLATILE_COLUMNS.has(key)));
}

/**
 * Digest of the generation inputs (`loadGenerationInputs`): each table's rows
 * without their volatile columns.
 */
export function generationInputsDigest(snapshot: Record<string, unknown>): string {
  const stripped: Record<string, unknown> = {};
  for (const [table, rows] of Object.entries(snapshot)) {
    stripped[table] = Array.isArray(rows) ? rows.map(stripRow) : stripRow(rows);
  }
  return sha256(canonicalJson(stripped));
}

/** The preview hash: tournament, options, inputs and the plan itself. */
export function computePreviewHash(args: {
  tournamentId: string;
  options: PreviewOptions;
  inputsDigest: string;
  plan: GenerationPlan;
}): string {
  const options = { ...args.options, acknowledge: [...new Set(args.options.acknowledge)].sort() };
  return sha256(
    canonicalJson({
      v: 1,
      tournamentId: args.tournamentId,
      options,
      inputs: args.inputsDigest,
      plan: args.plan,
    }),
  );
}

const TOKEN_VERSION = "v1";

/**
 * The signing key: the auth secret every deployment has (env-validation), so
 * every instance accepts the others' tokens. Without one (tests, a bare dev
 * shell) a per-process random key — tokens then live as long as the process.
 */
let processKey: Buffer | null = null;
function signingKey(): Buffer {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (secret) return createHash("sha256").update(`pairing-preview:${secret}`).digest();
  processKey ??= randomBytes(32);
  return processKey;
}

function mac(payload: string, previewHash: string): string {
  return createHmac("sha256", signingKey()).update(`${TOKEN_VERSION}.${payload}.${previewHash}`).digest("base64url");
}

/** `v1.<gzip(plan JSON), base64url>.<HMAC over version, payload and hash>`. */
export function encodePreviewToken(plan: GenerationPlan, previewHash: string): string {
  const payload = gzipSync(Buffer.from(JSON.stringify(plan), "utf8")).toString("base64url");
  return `${TOKEN_VERSION}.${payload}.${mac(payload, previewHash)}`;
}

/** The plan inside a token made for `previewHash`; null for anything else (forged, other hash, garbage). */
export function decodePreviewToken(token: string, previewHash: string): GenerationPlan | null {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) return null;
  const [, payload, signature] = parts;
  const expected = Buffer.from(mac(payload, previewHash));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const plan = JSON.parse(gunzipSync(Buffer.from(payload, "base64url")).toString("utf8")) as GenerationPlan;
    return plan && plan.version === 1 && Array.isArray(plan.rounds) ? plan : null;
  } catch {
    return null;
  }
}
