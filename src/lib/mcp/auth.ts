// MCP auth wiring (docs/plans/mcp-full-surface.md A5). `verifyMcpBearer` is
// the `verifyToken` callback for mcp-handler's `withMcpAuth(…, { required:
// false })`: no Bearer → anonymous (public tools keep working); an invalid
// Bearer → THROW, which mcp-handler turns into 401 + WWW-Authenticate; a
// valid token → AuthInfo whose `extra` carries the pinned McpAuthInfo
// contract. Tool code must read it back through `toMcpAuthContext()` (Zod
// validated) instead of trusting `extra` blindly.

import { z } from "zod";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { UserRole } from "@/generated/prisma/enums";
import { hasBearerAuthorization } from "@/lib/api-token/scope";
import { touchApiToken, verifyApiToken } from "@/lib/api-token/verify";

/** Pinned contract for `AuthInfo.extra`. */
export interface McpAuthInfo {
  token: string;
  tokenId: string;
  userId: string;
  email: string;
  role: UserRole;
  scope: "READ" | "READ_WRITE";
  allowDestructive: boolean;
}

export const mcpAuthInfoSchema = z.object({
  token: z.string().min(1),
  tokenId: z.string().min(1),
  userId: z.string().min(1),
  email: z.string(),
  role: z.enum(UserRole),
  scope: z.enum(["READ", "READ_WRITE"]),
  allowDestructive: z.boolean(),
});

/** Thrown (message deliberately token-free) for any unusable Bearer credential. */
export class McpInvalidTokenError extends Error {
  constructor() {
    super("Invalid API token");
    this.name = "McpInvalidTokenError";
  }
}

/** OAuth-style scope strings mirrored onto AuthInfo.scopes (informational). */
export function mcpScopesFor(scope: "READ" | "READ_WRITE", allowDestructive: boolean): string[] {
  const scopes = ["read"];
  if (scope === "READ_WRITE") scopes.push("write");
  if (scope === "READ_WRITE" && allowDestructive) scopes.push("destructive");
  return scopes;
}

export async function verifyMcpBearer(
  req: Request,
  bearerToken?: string,
): Promise<AuthInfo | undefined> {
  if (!bearerToken) {
    // mcp-handler only extracts "Bearer <token>"; a bare/malformed Bearer
    // header must not silently degrade to anonymous.
    if (hasBearerAuthorization(req.headers.get("authorization"))) {
      throw new McpInvalidTokenError();
    }
    return undefined;
  }

  const verified = await verifyApiToken(bearerToken);
  if (!verified) throw new McpInvalidTokenError();

  touchApiToken(verified.token.id);

  const extra: McpAuthInfo = {
    token: bearerToken,
    tokenId: verified.token.id,
    userId: verified.user.id,
    email: verified.user.email,
    role: verified.user.role,
    scope: verified.token.scope,
    allowDestructive: verified.token.allowDestructive,
  };

  return {
    token: bearerToken,
    clientId: verified.token.id,
    scopes: mcpScopesFor(verified.token.scope, verified.token.allowDestructive),
    expiresAt: verified.token.expiresAt
      ? Math.floor(verified.token.expiresAt.getTime() / 1000)
      : undefined,
    extra: { ...extra },
  };
}

/**
 * Validate and extract the McpAuthInfo from a tool call's `extra.authInfo`.
 * Returns null for anonymous calls or anything that doesn't match the
 * contract (never trust an unvalidated `extra`).
 */
export function toMcpAuthContext(authInfo: AuthInfo | undefined | null): McpAuthInfo | null {
  if (!authInfo?.extra) return null;
  const parsed = mcpAuthInfoSchema.safeParse(authInfo.extra);
  return parsed.success ? parsed.data : null;
}
