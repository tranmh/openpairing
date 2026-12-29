import { describe, it, expect } from "vitest";
import {
  classifyApiRequest,
  decideProxyApiTokenAction,
  hasApiTokenBearer,
  hasBearerAuthorization,
  isCookieOnlyApiRoute,
  isDestructiveApiRoute,
  isMutatingMethod,
  normalizeApiPath,
  parseBearer,
} from "../scope";

const T = "/api/tournaments/t1";

describe("isMutatingMethod", () => {
  it("treats only GET/HEAD/OPTIONS as safe", () => {
    for (const m of ["GET", "HEAD", "OPTIONS", "get"]) expect(isMutatingMethod(m)).toBe(false);
    for (const m of ["POST", "PUT", "PATCH", "DELETE", "post"]) expect(isMutatingMethod(m)).toBe(true);
  });
});

describe("normalizeApiPath", () => {
  it("decodes, collapses slashes, strips trailing slash and query", () => {
    expect(normalizeApiPath("/api/%61uth/session")).toBe("/api/auth/session");
    expect(normalizeApiPath("/api//me//tokens/")).toBe("/api/me/tokens");
    expect(normalizeApiPath("/api/me/tokens?x=1")).toBe("/api/me/tokens");
    expect(normalizeApiPath("/api/%E0%A4%A")).toBe("/api/%E0%A4%A");
  });
});

describe("isCookieOnlyApiRoute", () => {
  it.each([
    ["GET", "/api/auth"],
    ["GET", "/api/auth/session"],
    ["POST", "/api/auth/callback/credentials"],
    ["POST", "/api/auth/end-impersonation"],
    ["POST", "/api/account/change-password"],
    ["POST", "/api/admin/users/u1/impersonate"],
    ["POST", "/api/me/tokens"],
    ["POST", "/api/%61uth/signout"],
    ["POST", "/api/me/tokens/"],
  ])("%s %s is cookie-only", (m, p) => {
    expect(isCookieOnlyApiRoute(m, p)).toBe(true);
  });

  it.each([
    ["GET", "/api/me/tokens"],
    ["DELETE", "/api/me/tokens/abc"],
    ["GET", "/api/authors"],
    ["GET", "/api/account/change-password-help"],
    ["POST", "/api/admin/users/u1/reset-password"],
    ["GET", T],
  ])("%s %s is not cookie-only", (m, p) => {
    expect(isCookieOnlyApiRoute(m, p)).toBe(false);
  });
});

describe("isDestructiveApiRoute", () => {
  it.each([
    ["DELETE", T],
    ["POST", `${T}/reset`],
    ["POST", `${T}/restore`],
    ["POST", `${T}/backups/b1`],
    ["DELETE", `${T}/backups/b1`],
    ["DELETE", `${T}/rounds/3`],
    ["DELETE", `${T}/players`],
    ["DELETE", `${T}/players/p1`],
    ["POST", `${T}/players/reset-rating-snapshot`],
    ["DELETE", `${T}/teams/x`],
    ["DELETE", `${T}/stages/s`],
    ["POST", `${T}/stages/from-preset`],
    ["DELETE", `${T}/subgroups/g`],
    ["DELETE", `${T}/wam-groups`],
    ["DELETE", `${T}/images/i`],
    ["DELETE", `${T}/broadcast/sources/s`],
    ["DELETE", "/api/events/e1"],
    ["DELETE", "/api/rating-lists/r1"],
    ["DELETE", "/api/admin/users/u1"],
    ["POST", "/api/admin/users"],
    ["PATCH", "/api/admin/users/u1"],
    ["POST", "/api/admin/users/u1/reset-password"],
    ["DELETE", "/api/admin/ingest-feeds/f1"],
    ["POST", "/api/admin/jobs/backup-purge"],
    ["POST", "/api/account/players/fide-1/split"],
    ["delete", `${T}/`],
  ])("%s %s is destructive", (m, p) => {
    expect(isDestructiveApiRoute(m, p)).toBe(true);
  });

  it.each([
    // Explicitly write-but-not-destructive per the plan.
    ["POST", `${T}/rounds/3/regenerate`],
    ["POST", `${T}/rounds/3/reopen`],
    ["POST", `${T}/stages/s/reopen`],
    ["PUT", T],
    ["POST", `${T}/collaborators`],
    ["DELETE", `${T}/collaborators/u2`],
    ["POST", `${T}/invite-tokens`],
    // Mails the players of a finished tournament once per email: no data lost.
    ["POST", `${T}/notify-completed`],
    ["DELETE", `${T}/report-layouts/l1`],
    ["DELETE", "/api/me/aliases/a1"],
    ["POST", "/api/public/profile/k/erase"],
    ["GET", "/api/admin/users"],
    ["GET", "/api/admin/users/u1/tokens"],
    // Reads are never destructive.
    ["GET", T],
    ["GET", `${T}/backups/b1`],
    ["GET", `${T}/rounds/3`],
    ["GET", `${T}/players`],
    // Siblings that must not match by prefix.
    ["POST", `${T}/players`],
    ["PATCH", `${T}/players/p1`],
    ["POST", `${T}/wam-groups`],
    ["DELETE", "/api/tournaments"],
    ["DELETE", `${T}/rounds/3/pairings`],
    ["POST", `${T}/backups`],
  ])("%s %s is not destructive", (m, p) => {
    expect(isDestructiveApiRoute(m, p)).toBe(false);
  });
});

describe("classifyApiRequest", () => {
  it("combines the three flags", () => {
    expect(classifyApiRequest("GET", T)).toEqual({ mutating: false, destructive: false, cookieOnly: false });
    expect(classifyApiRequest("PUT", T)).toEqual({ mutating: true, destructive: false, cookieOnly: false });
    expect(classifyApiRequest("DELETE", T)).toEqual({ mutating: true, destructive: true, cookieOnly: false });
    expect(classifyApiRequest("POST", "/api/me/tokens")).toEqual({
      mutating: true,
      destructive: false,
      cookieOnly: true,
    });
  });
});

describe("decideProxyApiTokenAction", () => {
  const TOKEN = `Bearer opk_${"a".repeat(64)}`;
  it("rejects an API-token Bearer on cookie-only routes", () => {
    expect(decideProxyApiTokenAction("POST", "/api/account/change-password", TOKEN)).toEqual({
      action: "reject",
      status: 403,
      error: "apiTokenCookieOnly",
    });
    expect(decideProxyApiTokenAction("GET", "/api/auth/session", TOKEN).action).toBe("reject");
  });
  it("lets cookie requests through to cookie-only routes", () => {
    expect(decideProxyApiTokenAction("POST", "/api/account/change-password", null)).toEqual({
      action: "continue",
    });
  });
  it("lets non-API-token Bearer values through unchanged (NextAuth / route decides)", () => {
    for (const header of ["Bearer some-oauth-jwt", "Bearer opk_x", "Bearer", "Basic abc"]) {
      expect(decideProxyApiTokenAction("GET", "/api/auth/session", header)).toEqual({
        action: "continue",
      });
      expect(decideProxyApiTokenAction("POST", "/api/account/change-password", header)).toEqual({
        action: "continue",
      });
    }
  });
  it("lets an API-token Bearer through everywhere else (scope is enforced in the route)", () => {
    expect(decideProxyApiTokenAction("DELETE", T, TOKEN)).toEqual({ action: "continue" });
    expect(decideProxyApiTokenAction("GET", "/api/me/tokens", TOKEN)).toEqual({ action: "continue" });
  });
});

describe("hasApiTokenBearer", () => {
  it("is true only for a well-formed opk_ token", () => {
    expect(hasApiTokenBearer(`Bearer opk_${"0".repeat(64)}`)).toBe(true);
    expect(hasApiTokenBearer(`bearer  opk_${"f".repeat(64)} `)).toBe(true);
    expect(hasApiTokenBearer("Bearer opk_x")).toBe(false);
    expect(hasApiTokenBearer("Bearer eyJhbGciOi")).toBe(false);
    expect(hasApiTokenBearer(null)).toBe(false);
  });
});

describe("parseBearer / hasBearerAuthorization", () => {
  it("parses the token", () => {
    expect(parseBearer("Bearer abc")).toBe("abc");
    expect(parseBearer("bearer   abc ")).toBe("abc");
    expect(parseBearer("Basic abc")).toBeNull();
    expect(parseBearer("Bearer")).toBeNull();
    expect(parseBearer("Bearer a b")).toBeNull();
    expect(parseBearer(null)).toBeNull();
  });
  it("detects any Bearer credential, even malformed", () => {
    expect(hasBearerAuthorization("Bearer abc")).toBe(true);
    expect(hasBearerAuthorization("Bearer")).toBe(true);
    expect(hasBearerAuthorization("Bearer a b")).toBe(true);
    expect(hasBearerAuthorization("Basic abc")).toBe(false);
    expect(hasBearerAuthorization("Bearerx")).toBe(false);
    expect(hasBearerAuthorization(undefined)).toBe(false);
  });
});
