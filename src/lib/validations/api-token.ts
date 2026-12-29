// Personal API tokens — request schema + response serializer
// (docs/plans/mcp-full-surface.md A7). Shared by /api/me/tokens,
// /api/admin/users/[id]/tokens and the account tokens UI.

import { z } from "zod";
import { MAX_EXPIRY_DAYS, tokenStatus, type ApiTokenStatus } from "@/lib/api-token/constants";

export const API_TOKEN_SCOPES = ["READ", "READ_WRITE"] as const;
export type ApiTokenScopeValue = (typeof API_TOKEN_SCOPES)[number];

/** Expiry presets offered by the UI; the API accepts any 1..MAX_EXPIRY_DAYS. */
export const API_TOKEN_EXPIRY_PRESETS = [30, 90, 365, null] as const;

export const apiTokenCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    scope: z.enum(API_TOKEN_SCOPES).default("READ"),
    allowDestructive: z.boolean().default(false),
    // null = never expires.
    expiresInDays: z.number().int().min(1).max(MAX_EXPIRY_DAYS).nullable().default(null),
  })
  .refine((v) => !v.allowDestructive || v.scope === "READ_WRITE", {
    message: "allowDestructive requires scope READ_WRITE",
    path: ["allowDestructive"],
  });

export type ApiTokenCreateInput = z.input<typeof apiTokenCreateSchema>;
export type ApiTokenCreate = z.output<typeof apiTokenCreateSchema>;

export const apiTokenCreateDefaults: ApiTokenCreate = {
  name: "",
  scope: "READ",
  allowDestructive: false,
  expiresInDays: 90,
};

/** Columns needed to serialize a token row (never `tokenHash`). */
export const apiTokenPublicSelect = {
  id: true,
  name: true,
  tokenPrefix: true,
  scope: true,
  allowDestructive: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
} as const;

export interface ApiTokenRowLike {
  id: string;
  name: string;
  tokenPrefix: string;
  scope: ApiTokenScopeValue;
  allowDestructive: boolean;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface SerializedApiToken {
  id: string;
  name: string;
  prefix: string;
  scope: ApiTokenScopeValue;
  allowDestructive: boolean;
  status: ApiTokenStatus;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Wire shape for a token row. Picks fields explicitly — `tokenHash` can never leak. */
export function serializeApiToken(row: ApiTokenRowLike, now: Date = new Date()): SerializedApiToken {
  return {
    id: row.id,
    name: row.name,
    prefix: row.tokenPrefix,
    scope: row.scope,
    allowDestructive: row.allowDestructive,
    status: tokenStatus(row, now),
    expiresAt: iso(row.expiresAt),
    lastUsedAt: iso(row.lastUsedAt),
    revokedAt: iso(row.revokedAt),
    createdAt: row.createdAt.toISOString(),
  };
}

/** `where` fragment for tokens that still count against the per-user cap. */
export function activeApiTokenWhere(now: Date = new Date()) {
  return {
    revokedAt: null,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
}
