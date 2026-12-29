// Per-call MCP context + tier gate (docs/plans/mcp-full-surface.md B1, B9).
//
// `buildContext(extra)` turns the SDK's RequestHandlerExtra into the small
// McpContext every tool handler receives: the validated token (or null),
// the raw request headers, a locale for REST error messages, a locale for
// the names REST persists (see `nameLocale` below), the client IP for the
// loopback hop, and a `callApi` already bound to all of them.
// `requireTier` is the early, friendlier refusal; the REST layer behind
// `callApi` stays the single enforcement point.

import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { defaultLocale, locales } from "@/i18n/config";
import { isDestructiveApiRoute } from "@/lib/api-token/scope";
import { canManageTournaments, isAdminTier } from "@/lib/roles";
import { toMcpAuthContext } from "./auth";
import { callApi as defaultCallApi, type CallApiOptions, type CallApiResult } from "./api-client";
import { clientIpFromHeaders, type McpHeaders } from "./rate-limit";
import type { McpAuthInfo, McpContext, McpTier, RestRef } from "./types";

/** The subset of the SDK's RequestHandlerExtra that buildContext reads. */
export interface McpRequestExtra {
  authInfo?: AuthInfo;
  requestInfo?: { headers?: McpHeaders };
  signal?: AbortSignal;
}

export interface BuildContextOptions {
  /** Override the dispatcher (tests). Defaults to the real loopback `callApi`. */
  callApi?: (o: CallApiOptions) => Promise<CallApiResult>;
}

/** Locale MCP callers get when the request names none: LLMs read English best. */
export const MCP_DEFAULT_LOCALE = "en";

function headerValue(headers: McpHeaders, name: string): string | undefined {
  const v = headers?.[name] ?? headers?.[name.toLowerCase()];
  if (Array.isArray(v)) return v.join(name === "cookie" ? "; " : ", ");
  return v;
}

function isSupportedLocale(value: string): boolean {
  return (locales as readonly string[]).includes(value);
}

function localeFromCookie(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== "NEXT_LOCALE") continue;
    const raw = part.slice(eq + 1).trim();
    let value = raw;
    try {
      value = decodeURIComponent(raw);
    } catch {
      // keep raw
    }
    return isSupportedLocale(value) ? value : undefined;
  }
  return undefined;
}

function localeFromAcceptLanguage(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const ranked = header
    .split(",")
    .map((entry, index) => {
      const [tag, ...params] = entry.trim().split(";");
      const qParam = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const q = qParam ? Number(qParam.slice(2)) : 1;
      return { tag: tag.trim().toLowerCase(), q: Number.isFinite(q) ? q : 0, index };
    })
    .filter((e) => e.tag.length > 0 && e.tag !== "*" && e.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const { tag } of ranked) {
    if (isSupportedLocale(tag)) return tag;
    const primary = tag.split("-")[0];
    if (primary && isSupportedLocale(primary)) return primary;
  }
  return undefined;
}

/**
 * The locale the MCP client really stated: NEXT_LOCALE cookie, then
 * Accept-Language; undefined when it sent neither (or only unsupported ones).
 */
export function explicitLocaleFromHeaders(headers: McpHeaders): string | undefined {
  return (
    localeFromCookie(headerValue(headers, "cookie")) ??
    localeFromAcceptLanguage(headerValue(headers, "accept-language"))
  );
}

/** NEXT_LOCALE cookie, then Accept-Language, else "en". Only supported locales. */
export function localeFromHeaders(headers: McpHeaders): string {
  return explicitLocaleFromHeaders(headers) ?? MCP_DEFAULT_LOCALE;
}

export function buildContext(extra: McpRequestExtra, opts: BuildContextOptions = {}): McpContext {
  const auth = toMcpAuthContext(extra.authInfo);
  const headers = extra.requestInfo?.headers;
  const explicitLocale = explicitLocaleFromHeaders(headers);
  // Messages: English unless the client asked otherwise (LLMs read it best).
  const locale = explicitLocale ?? MCP_DEFAULT_LOCALE;
  // Persisted names (stage names, group labels) are data shown on public pages
  // and exports: they must not follow the transport's message default. Without
  // an explicit client locale they use the application default, which is what
  // they were before names were localized.
  const nameLocale = explicitLocale ?? defaultLocale;
  const clientIp = clientIpFromHeaders(headers);
  const signal = extra.signal;
  const dispatch = opts.callApi ?? defaultCallApi;
  return {
    auth,
    headers,
    locale,
    nameLocale,
    clientIp,
    signal,
    callApi: (req) =>
      dispatch({ ...req, auth, locale, nameLocale: req.nameLocale ?? nameLocale, clientIp, signal }),
  };
}

const TIER_LABEL: Record<McpTier, string> = {
  public: "no authentication",
  player: "a personal API token",
  read: "an API token of an arbiter or admin account",
  write: "a READ_WRITE API token of an arbiter or admin account",
  destructive:
    'a READ_WRITE API token with "allow destructive actions" of an arbiter or admin account',
  admin: "a READ_WRITE API token of an admin account",
  super_admin: "a READ_WRITE API token of a super-admin account",
};

/** Pure tier ladder (B1). Returns the failing reason, or null when `auth` satisfies `tier`. */
export function tierFailure(
  auth: McpAuthInfo | null,
  tier: McpTier,
  opts: { readOnly?: boolean } = {},
): "UNAUTHENTICATED" | "FORBIDDEN" | null {
  if (tier === "public") return null;
  if (!auth) return "UNAUTHENTICATED";
  if (tier === "player") return null;
  if (!canManageTournaments(auth.role)) return "FORBIDDEN";
  if (tier === "read") return null;
  // Read-only admin/super_admin tools (annotations.readOnlyHint) only need the
  // role, not a READ_WRITE scope — the REST GET behind them accepts a READ token.
  const readOnlyAdmin = opts.readOnly === true && (tier === "admin" || tier === "super_admin");
  if (!readOnlyAdmin && auth.scope !== "READ_WRITE") return "FORBIDDEN";
  if (tier === "write") return null;
  if (tier === "destructive") return auth.allowDestructive ? null : "FORBIDDEN";
  if (!isAdminTier(auth.role)) return "FORBIDDEN";
  if (tier === "admin") return null;
  // super_admin
  return auth.role === "SUPER_ADMIN" ? null : "FORBIDDEN";
}

/**
 * Early tier check for a tool call. Returns an isError CallToolResult with
 * `structuredContent: { code, required }`, or null when the call may proceed.
 */
export function requireTier(
  ctx: Pick<McpContext, "auth">,
  tier: McpTier,
  opts: { readOnly?: boolean } = {},
): CallToolResult | null {
  const failure = tierFailure(ctx.auth, tier, opts);
  if (!failure) return null;
  const message =
    failure === "UNAUTHENTICATED"
      ? `Authentication required: this tool needs ${TIER_LABEL[tier]}. Connect with "Authorization: Bearer opk_…" (create a token on /account/tokens).`
      : `Forbidden: this tool needs ${TIER_LABEL[tier]}.`;
  return {
    isError: true,
    content: [{ type: "text", text: message }],
    structuredContent: { code: failure, required: tier },
  };
}

/**
 * B1: a tool's destructive requirement is DERIVED from its REST mapping via
 * `isDestructiveApiRoute()` (same list the REST layer enforces), so an
 * `admin` tool wrapping a destructive route (delete_user) also needs the
 * token's `allowDestructive` flag.
 */
export function restIsDestructive(rest: readonly RestRef[]): boolean {
  return rest.some((r) => isDestructiveApiRoute(r.method, r.path));
}

/**
 * Full per-tool gate used by the route: `requireTier(tool.tier)` plus the
 * derived destructive check. Returns an isError result or null.
 */
export function requireToolAccess(
  ctx: Pick<McpContext, "auth">,
  tool: { tier: McpTier; rest: readonly RestRef[]; annotations?: { readOnlyHint?: boolean } },
): CallToolResult | null {
  const denied = requireTier(ctx, tool.tier, { readOnly: tool.annotations?.readOnlyHint === true });
  if (denied) return denied;
  if (tool.tier !== "public" && tool.tier !== "destructive" && restIsDestructive(tool.rest)) {
    return requireTier(ctx, "destructive");
  }
  return null;
}
