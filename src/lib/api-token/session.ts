// The single choke point that turns an incoming API request into a session
// (docs/plans/mcp-full-surface.md Part A2). `requireAuth()` in
// src/lib/auth-helpers.ts calls this, so every require* guard accepts both
// the NextAuth cookie and personal API tokens (`Authorization: Bearer opk_…`).
//
// Rules:
//  - No Bearer header → NextAuth `auth()` exactly as before.
//  - Bearer present but invalid/revoked/expired → denied 401. NEVER falls
//    back to the cookie, so a stale token can't silently act as the browser.
//  - Valid token → scope enforcement from the proxy's method/path hints
//    (cookie-only → 403, READ token on a mutating method → 403, destructive
//    route without `allowDestructive` → 403), then a Session-shaped object
//    with no `impersonatedBy` (tokens never carry impersonation).

import type { Session } from "next-auth";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import type { ApiTokenScope } from "@/generated/prisma/enums";
import {
  API_METHOD_HINT_HEADER,
  API_PATH_HINT_HEADER,
  classifyApiRequest,
  hasBearerAuthorization,
  parseBearer,
} from "./scope";
import { touchApiToken, verifyApiToken } from "./verify";

export type ApiTokenDeniedKey =
  | "apiTokenInvalid"
  | "apiTokenReadOnly"
  | "apiTokenDestructiveRequired"
  | "apiTokenCookieOnly";

export interface ResolvedApiToken {
  id: string;
  scope: ApiTokenScope;
  allowDestructive: boolean;
}

export type ResolvedSession =
  | {
      kind: "session";
      session: Session;
      authKind: "cookie" | "token";
      apiToken?: ResolvedApiToken;
    }
  | { kind: "anonymous" }
  | { kind: "denied"; status: 401 | 403; errorKey: ApiTokenDeniedKey };

/** Session lifetime reported for token sessions without their own expiry. */
const TOKEN_SESSION_FALLBACK_TTL_MS = 60 * 60 * 1000;

/**
 * Request headers, or null when called outside a request scope (unit tests,
 * background jobs) — callers then fall back to plain `auth()`.
 */
async function readRequestHeaders(): Promise<Headers | null> {
  try {
    const h = await headers();
    return h ?? null;
  } catch {
    return null;
  }
}

async function cookieSession(): Promise<ResolvedSession> {
  const session = await auth();
  if (!session?.user?.id) return { kind: "anonymous" };
  return { kind: "session", session, authKind: "cookie" };
}

function denied(status: 401 | 403, errorKey: ApiTokenDeniedKey): ResolvedSession {
  return { kind: "denied", status, errorKey };
}

export async function resolveApiSession(): Promise<ResolvedSession> {
  const h = await readRequestHeaders();
  const authorization = h?.get("authorization");
  if (!h || !hasBearerAuthorization(authorization)) {
    return cookieSession();
  }

  const verified = await verifyApiToken(parseBearer(authorization));
  if (!verified) return denied(401, "apiTokenInvalid");

  // The proxy strips client-supplied copies and stamps these on every
  // request. Missing → we can't classify the request; refuse rather than
  // guess (conservative).
  const method = h.get(API_METHOD_HINT_HEADER);
  const path = h.get(API_PATH_HINT_HEADER);
  if (!method || !path) return denied(401, "apiTokenInvalid");

  const cls = classifyApiRequest(method, path);
  if (cls.cookieOnly) return denied(403, "apiTokenCookieOnly");
  if (cls.mutating && verified.token.scope !== "READ_WRITE") {
    return denied(403, "apiTokenReadOnly");
  }
  if (cls.destructive && !verified.token.allowDestructive) {
    return denied(403, "apiTokenDestructiveRequired");
  }

  touchApiToken(verified.token.id);

  const expires = verified.token.expiresAt ?? new Date(Date.now() + TOKEN_SESSION_FALLBACK_TTL_MS);
  const session: Session = {
    user: {
      id: verified.user.id,
      email: verified.user.email,
      name: verified.user.name,
      role: verified.user.role,
      mustChangePassword: false,
    },
    expires: expires.toISOString(),
  };

  return {
    kind: "session",
    session,
    authKind: "token",
    apiToken: {
      id: verified.token.id,
      scope: verified.token.scope,
      allowDestructive: verified.token.allowDestructive,
    },
  };
}

/**
 * Cookie-only session lookup for routes a token must never drive
 * (change-password, end-impersonation, …). Returns null when the request
 * carries any Bearer credential, even alongside a valid cookie — the proxy
 * already 403s those paths, this is defence in depth and grep-able intent.
 */
export async function requireCookieSession(): Promise<Session | null> {
  const h = await readRequestHeaders();
  if (h && hasBearerAuthorization(h.get("authorization"))) return null;
  return auth();
}
