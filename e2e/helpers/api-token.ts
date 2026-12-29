/**
 * Personal API token helpers for e2e (docs/plans/mcp-full-surface.md).
 *
 * - `mintApiToken` creates a token through the real cookie-only endpoint
 *   (POST /api/me/tokens) using an already logged-in driver.
 * - `bearerRequest` calls the API with ONLY the Bearer credential (Node
 *   fetch, no cookie jar), so a test can't accidentally pass on the
 *   driver's session cookie.
 */
import type { TournamentDriver } from "../drivers/tournament-driver";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

export interface MintedApiToken {
  token: string;
  apiToken: {
    id: string;
    name: string;
    prefix: string;
    scope: "READ" | "READ_WRITE";
    allowDestructive: boolean;
    status: "active" | "revoked" | "expired";
    expiresAt: string | null;
    lastUsedAt: string | null;
    revokedAt: string | null;
    createdAt: string;
  };
}

export async function mintApiToken(
  driver: TournamentDriver,
  opts: {
    name?: string;
    scope?: "READ" | "READ_WRITE";
    allowDestructive?: boolean;
    expiresInDays?: number | null;
  } = {},
): Promise<MintedApiToken> {
  const res = await driver.rawRequest("POST", "/api/me/tokens", {
    name: opts.name ?? "e2e token",
    scope: opts.scope ?? "READ",
    allowDestructive: opts.allowDestructive ?? false,
    expiresInDays: opts.expiresInDays ?? null,
  });
  if (res.status !== 201) {
    throw new Error(`mintApiToken failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body as MintedApiToken;
}

export interface BearerResponse {
  status: number;
  body: unknown;
  headers: Headers;
}

export async function bearerRequest(
  token: string | null,
  method: string,
  path: string,
  opts: { body?: unknown; headers?: Record<string, string> } = {},
): Promise<BearerResponse> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(opts.headers ?? {}),
  };
  if (token !== null) headers.Authorization = `Bearer ${token}`;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body,
    redirect: "manual",
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

export function errorOf(res: { body: unknown }): string | undefined {
  const b = res.body as { error?: unknown } | null;
  return typeof b?.error === "string" ? b.error : undefined;
}
