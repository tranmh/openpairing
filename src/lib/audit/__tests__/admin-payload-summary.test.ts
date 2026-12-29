import { describe, test, expect } from "vitest";
import { summarizeAdminAuditPayload } from "../admin-payload-summary";

// Pure formatter for the /admin/audit table's details column. Payloads come
// from the DB as untyped Json — the helper must tolerate any shape.

describe("summarizeAdminAuditPayload", () => {
  test("USER_ROLE_CHANGED renders before → after roles", () => {
    expect(
      summarizeAdminAuditPayload("USER_ROLE_CHANGED", {
        before: { role: "ARBITER", name: "T" },
        after: { role: "ADMIN", name: "T" },
      }),
    ).toBe("ARBITER → ADMIN");
  });

  test("USER_UPDATED renders before → after names", () => {
    expect(
      summarizeAdminAuditPayload("USER_UPDATED", {
        before: { role: "ARBITER", name: "Old Name" },
        after: { role: "ARBITER", name: "New Name" },
      }),
    ).toBe("Old Name → New Name");
  });

  test("USER_UPDATED of a league club's admins names the step and the club", () => {
    expect(summarizeAdminAuditPayload("USER_UPDATED", { leagueClubOfficial: "removed", clubId: "c1", clubName: "SK Nord" })).toBe("club admin removed · SK Nord");
  });

  test("USER_CREATED and USER_DELETED render the role", () => {
    expect(summarizeAdminAuditPayload("USER_CREATED", { role: "PLAYER" })).toBe(
      "PLAYER",
    );
    expect(summarizeAdminAuditPayload("USER_DELETED", { role: "ARBITER" })).toBe(
      "ARBITER",
    );
  });

  test("USER_IMPERSONATED renders the target role", () => {
    expect(
      summarizeAdminAuditPayload("USER_IMPERSONATED", { targetRole: "PLAYER" }),
    ).toBe("PLAYER");
  });

  test("USER_PASSWORD_RESET renders empty (nothing useful beyond the emails)", () => {
    expect(
      summarizeAdminAuditPayload("USER_PASSWORD_RESET", { smtpConfigured: true }),
    ).toBe("");
  });

  test("API_TOKEN_CREATED renders name, prefix and scope flags", () => {
    expect(
      summarizeAdminAuditPayload("API_TOKEN_CREATED", {
        tokenId: "t1",
        name: "Claude",
        prefix: "opk_a1b2c3",
        scope: "READ_WRITE",
        allowDestructive: true,
        by: "self",
      }),
    ).toBe("Claude (opk_a1b2c3…) · READ_WRITE+destructive");
    expect(
      summarizeAdminAuditPayload("API_TOKEN_CREATED", {
        name: "CI",
        prefix: "opk_000000",
        scope: "READ",
        allowDestructive: false,
      }),
    ).toBe("CI (opk_000000…) · READ");
  });

  test("API_TOKEN_REVOKED renders the token and who revoked it", () => {
    expect(
      summarizeAdminAuditPayload("API_TOKEN_REVOKED", {
        tokenId: "t1",
        name: "Claude",
        prefix: "opk_a1b2c3",
        by: "admin",
      }),
    ).toBe("Claude (opk_a1b2c3…) · by admin");
    expect(summarizeAdminAuditPayload("API_TOKEN_REVOKED", { by: "self" })).toBe("by self");
    expect(summarizeAdminAuditPayload("API_TOKEN_REVOKED", {})).toBe("");
  });

  test("API_TOKEN_REVOKED bulk revocation renders the count and the trigger", () => {
    expect(
      summarizeAdminAuditPayload("API_TOKEN_REVOKED", { by: "password-change", count: 3 }),
    ).toBe("3 tokens · by password-change");
    expect(
      summarizeAdminAuditPayload("API_TOKEN_REVOKED", { by: "admin-reset", count: 1 }),
    ).toBe("1 token · by admin-reset");
    expect(
      summarizeAdminAuditPayload("API_TOKEN_REVOKED", { by: "password-reset", count: "x" }),
    ).toBe("by password-reset");
  });

  test("malformed or missing payloads never throw", () => {
    expect(summarizeAdminAuditPayload("USER_ROLE_CHANGED", null)).toBe("");
    expect(summarizeAdminAuditPayload("USER_ROLE_CHANGED", "garbage")).toBe("");
    expect(summarizeAdminAuditPayload("USER_ROLE_CHANGED", {})).toBe("");
    expect(summarizeAdminAuditPayload("USER_CREATED", { role: 42 })).toBe("");
  });
});
