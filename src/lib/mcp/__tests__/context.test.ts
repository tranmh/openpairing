import { describe, it, expect, vi } from "vitest";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import {
  buildContext,
  localeFromHeaders,
  requireTier,
  requireToolAccess,
  restIsDestructive,
  tierFailure,
} from "../context";
import type { McpTier } from "../types";
import { TOKENS, json, type TokenName } from "./helpers";
import { defaultLocale } from "@/i18n/config";

const TIERS: McpTier[] = ["public", "player", "read", "write", "destructive", "admin", "super_admin"];

// Expected outcome per (token, tier): "ok" | "UNAUTHENTICATED" | "FORBIDDEN".
const LADDER: Record<TokenName, Record<McpTier, string>> = {
  none: {
    public: "ok",
    player: "UNAUTHENTICATED",
    read: "UNAUTHENTICATED",
    write: "UNAUTHENTICATED",
    destructive: "UNAUTHENTICATED",
    admin: "UNAUTHENTICATED",
    super_admin: "UNAUTHENTICATED",
  },
  player: {
    public: "ok",
    player: "ok",
    read: "FORBIDDEN",
    write: "FORBIDDEN",
    destructive: "FORBIDDEN",
    admin: "FORBIDDEN",
    super_admin: "FORBIDDEN",
  },
  arbiterRead: {
    public: "ok",
    player: "ok",
    read: "ok",
    write: "FORBIDDEN",
    destructive: "FORBIDDEN",
    admin: "FORBIDDEN",
    super_admin: "FORBIDDEN",
  },
  arbiterWrite: {
    public: "ok",
    player: "ok",
    read: "ok",
    write: "ok",
    destructive: "FORBIDDEN",
    admin: "FORBIDDEN",
    super_admin: "FORBIDDEN",
  },
  arbiterDestructive: {
    public: "ok",
    player: "ok",
    read: "ok",
    write: "ok",
    destructive: "ok",
    admin: "FORBIDDEN",
    super_admin: "FORBIDDEN",
  },
  admin: {
    public: "ok",
    player: "ok",
    read: "ok",
    write: "ok",
    destructive: "ok",
    admin: "ok",
    super_admin: "FORBIDDEN",
  },
  superAdmin: {
    public: "ok",
    player: "ok",
    read: "ok",
    write: "ok",
    destructive: "ok",
    admin: "ok",
    super_admin: "ok",
  },
};

describe("tier ladder (B1)", () => {
  for (const [tokenName, row] of Object.entries(LADDER) as [TokenName, Record<McpTier, string>][]) {
    for (const tier of TIERS) {
      it(`${tokenName} × ${tier} → ${row[tier]}`, () => {
        const auth = TOKENS[tokenName];
        expect(tierFailure(auth, tier) ?? "ok").toBe(row[tier]);
        const result = requireTier({ auth }, tier);
        if (row[tier] === "ok") {
          expect(result).toBeNull();
        } else {
          expect(result?.isError).toBe(true);
          expect(result?.structuredContent).toEqual({ code: row[tier], required: tier });
        }
      });
    }
  }

  it("admin tier still requires READ_WRITE scope", () => {
    expect(tierFailure({ ...TOKENS.admin, scope: "READ" }, "admin")).toBe("FORBIDDEN");
    // read-only admin tools only need the role, not READ_WRITE
    expect(tierFailure({ ...TOKENS.admin, scope: "READ" }, "admin", { readOnly: true })).toBeNull();
    expect(tierFailure({ ...TOKENS.superAdmin, scope: "READ" }, "super_admin", { readOnly: true })).toBeNull();
    expect(tierFailure({ ...TOKENS.arbiterRead }, "admin", { readOnly: true })).toBe("FORBIDDEN");
    expect(tierFailure({ ...TOKENS.arbiterRead }, "write", { readOnly: true })).toBe("FORBIDDEN");
    expect(tierFailure({ ...TOKENS.admin, scope: "READ" }, "read")).toBeNull();
  });

  it("admin tier does not require allowDestructive", () => {
    expect(tierFailure({ ...TOKENS.admin, allowDestructive: false }, "admin")).toBeNull();
  });

  it("an unknown/stale role is denied above player", () => {
    const stale = { ...TOKENS.superAdmin, role: "UNKNOWN" as never };
    expect(tierFailure(stale, "player")).toBeNull();
    expect(tierFailure(stale, "read")).toBe("FORBIDDEN");
  });
});

describe("requireToolAccess (derived destructive)", () => {
  const deleteUser = { tier: "admin" as McpTier, rest: [{ method: "DELETE" as const, path: "/api/admin/users/{id}" }] };
  const listUsers = { tier: "admin" as McpTier, rest: [{ method: "GET" as const, path: "/api/admin/users" }] };

  it("detects destructive REST mappings via scope.ts", () => {
    expect(restIsDestructive(deleteUser.rest)).toBe(true);
    expect(restIsDestructive(listUsers.rest)).toBe(false);
    expect(restIsDestructive([{ method: "DELETE", path: "/api/tournaments/{id}/rounds/{roundNumber}" }])).toBe(true);
  });

  it("requires allowDestructive for an admin tool wrapping a destructive route", () => {
    const denied = requireToolAccess({ auth: { ...TOKENS.admin, allowDestructive: false } }, deleteUser);
    expect(denied?.structuredContent).toEqual({ code: "FORBIDDEN", required: "destructive" });
    expect(requireToolAccess({ auth: TOKENS.admin }, deleteUser)).toBeNull();
  });

  it("does not add the destructive check to non-destructive tools", () => {
    expect(requireToolAccess({ auth: { ...TOKENS.admin, allowDestructive: false } }, listUsers)).toBeNull();
  });

  it("reports the tier failure first", () => {
    expect(requireToolAccess({ auth: TOKENS.arbiterDestructive }, deleteUser)?.structuredContent).toEqual({
      code: "FORBIDDEN",
      required: "admin",
    });
  });
});

describe("localeFromHeaders", () => {
  it.each([
    [{}, "en"],
    [undefined, "en"],
    [{ cookie: "NEXT_LOCALE=de" }, "de"],
    [{ cookie: "foo=bar; NEXT_LOCALE=fr; x=y" }, "fr"],
    [{ cookie: "NEXT_LOCALE=xx" }, "en"],
    [{ "accept-language": "de-DE,de;q=0.9,en;q=0.8" }, "de"],
    [{ "accept-language": "xx, fr;q=0.5, de;q=0.7" }, "de"],
    [{ "accept-language": "*" }, "en"],
    [{ "accept-language": "de;q=0" }, "en"],
    [{ cookie: "NEXT_LOCALE=ru", "accept-language": "de" }, "ru"],
    [{ cookie: "NEXT_LOCALE=zz", "accept-language": "it" }, "it"],
    [{ cookie: ["a=b", "NEXT_LOCALE=pl"] }, "pl"],
  ] as const)("%j → %s", (headers, expected) => {
    expect(localeFromHeaders(headers as never)).toBe(expected);
  });
});

describe("buildContext", () => {
  const authInfo: AuthInfo = {
    token: TOKENS.arbiterWrite.token,
    clientId: TOKENS.arbiterWrite.tokenId,
    scopes: ["read", "write"],
    extra: { ...TOKENS.arbiterWrite },
  };

  it("binds auth, locale, client IP and signal into callApi", async () => {
    const dispatch = vi.fn().mockResolvedValue(json({ ok: true }));
    const signal = new AbortController().signal;
    const ctx = buildContext(
      {
        authInfo,
        requestInfo: { headers: { "x-forwarded-for": "9.9.9.9, 10.0.0.1", cookie: "NEXT_LOCALE=de" } },
        signal,
      },
      { callApi: dispatch },
    );
    expect(ctx.auth).toEqual(TOKENS.arbiterWrite);
    expect(ctx.locale).toBe("de");
    expect(ctx.clientIp).toBe("9.9.9.9");
    await ctx.callApi({ method: "GET", path: "/api/tournaments" });
    expect(dispatch).toHaveBeenCalledWith({
      method: "GET",
      path: "/api/tournaments",
      auth: TOKENS.arbiterWrite,
      locale: "de",
      // The cookie is an explicit client choice, so it names persisted data too.
      nameLocale: "de",
      clientIp: "9.9.9.9",
      signal,
    });
  });

  it("is anonymous without authInfo and ignores an unvalidated extra", () => {
    expect(buildContext({}).auth).toBeNull();
    expect(buildContext({ authInfo: { ...authInfo, extra: { userId: "x" } } }).auth).toBeNull();
    expect(buildContext({}).locale).toBe("en");
    expect(buildContext({}).clientIp).toBeUndefined();
  });

  it("persisted names default to the application locale, not the MCP message default", async () => {
    const dispatch = vi.fn().mockResolvedValue(json({ ok: true }));
    const ctx = buildContext({ requestInfo: { headers: {} } }, { callApi: dispatch });
    // Messages: English for LLMs. Names written into the database: the app
    // default (src/i18n/config.ts), exactly what they were before localization.
    expect(ctx.locale).toBe("en");
    expect(ctx.nameLocale).toBe(defaultLocale);
    await ctx.callApi({ method: "POST", path: "/api/tournaments/t1/stages/from-preset", body: {} });
    expect(dispatch.mock.calls[0][0]).toMatchObject({ locale: "en", nameLocale: defaultLocale });
  });

  it.each([
    [{ cookie: "NEXT_LOCALE=fr" }, "fr"],
    [{ "accept-language": "en-GB,en;q=0.8" }, "en"],
    [{ "accept-language": "*" }, defaultLocale],
    [{ cookie: "NEXT_LOCALE=xx" }, defaultLocale],
  ] as const)("a locale the client really sent names the data too: %j → %s", async (headers, expected) => {
    const dispatch = vi.fn().mockResolvedValue(json({ ok: true }));
    const ctx = buildContext({ requestInfo: { headers } }, { callApi: dispatch });
    expect(ctx.nameLocale).toBe(expected);
    await ctx.callApi({ method: "GET", path: "/api/health" });
    expect(dispatch.mock.calls[0][0].nameLocale).toBe(expected);
  });

  it("a per-call nameLocale (a tool's explicit locale argument) wins over the context's", async () => {
    const dispatch = vi.fn().mockResolvedValue(json({ ok: true }));
    const ctx = buildContext({ requestInfo: { headers: { cookie: "NEXT_LOCALE=fr" } } }, { callApi: dispatch });
    await ctx.callApi({ method: "GET", path: "/api/health", nameLocale: "en" });
    expect(dispatch.mock.calls[0][0]).toMatchObject({ locale: "fr", nameLocale: "en" });
  });

  it("does not forward a placeholder IP to the loopback hop when no header names one", async () => {
    const dispatch = vi.fn(async () => ({ status: 200 }) as never);
    const ctx = buildContext({ requestInfo: { headers: {} } }, { callApi: dispatch });
    await ctx.callApi({ method: "GET", path: "/api/health" });
    expect(dispatch.mock.calls[0]).toEqual([expect.objectContaining({ clientIp: undefined })]);
  });
});
