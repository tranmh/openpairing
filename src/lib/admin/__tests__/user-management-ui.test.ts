import { describe, test, expect } from "vitest";
import {
  assignableRoles,
  canChangeRole,
  canDeleteUser,
  canImpersonateUser,
  canManageTokens,
  canResetPassword,
} from "../user-management-ui";

// Client-side mirror of the API permission matrix in
// docs/plans/role-separation.md. The API is the enforcement layer; these
// helpers exist so the admin user table never renders an affordance that
// the API will answer with 403.

const arbiter = { role: "ARBITER", isSystemAdmin: false, isSelf: false };
const player = { role: "PLAYER", isSystemAdmin: false, isSelf: false };
const admin = { role: "ADMIN", isSystemAdmin: false, isSelf: false };
const superAdmin = { role: "SUPER_ADMIN", isSystemAdmin: false, isSelf: false };
const systemAdmin = { role: "SUPER_ADMIN", isSystemAdmin: true, isSelf: false };
const self = { role: "ADMIN", isSystemAdmin: false, isSelf: true };

describe("assignableRoles", () => {
  test("plain ADMIN can only assign the manage tier or lower (no admin tier)", () => {
    expect(assignableRoles("ADMIN")).toEqual(["ARBITER", "PLAYER"]);
  });

  test("SUPER_ADMIN can assign the full ladder including the admin tier", () => {
    expect(assignableRoles("SUPER_ADMIN")).toEqual([
      "SUPER_ADMIN",
      "ADMIN",
      "ARBITER",
      "PLAYER",
    ]);
  });

  test("non-admin callers get nothing (defensive default)", () => {
    expect(assignableRoles("ARBITER")).toEqual([]);
    expect(assignableRoles("PLAYER")).toEqual([]);
    expect(assignableRoles("")).toEqual([]);
  });
});

describe("canChangeRole", () => {
  test("never for self or the bootstrap system admin", () => {
    expect(canChangeRole("SUPER_ADMIN", self)).toBe(false);
    expect(canChangeRole("SUPER_ADMIN", systemAdmin)).toBe(false);
  });

  test("plain ADMIN cannot touch admin-tier rows (API answers 403)", () => {
    expect(canChangeRole("ADMIN", admin)).toBe(false);
    expect(canChangeRole("ADMIN", superAdmin)).toBe(false);
  });

  test("plain ADMIN can change ARBITER/PLAYER rows", () => {
    expect(canChangeRole("ADMIN", arbiter)).toBe(true);
    expect(canChangeRole("ADMIN", player)).toBe(true);
  });

  test("SUPER_ADMIN can change any non-self, non-system row", () => {
    expect(canChangeRole("SUPER_ADMIN", admin)).toBe(true);
    expect(canChangeRole("SUPER_ADMIN", superAdmin)).toBe(true);
    expect(canChangeRole("SUPER_ADMIN", arbiter)).toBe(true);
  });
});

describe("canImpersonateUser", () => {
  test("admin-tier targets are blocked for everyone (cookie carries the target's role)", () => {
    expect(canImpersonateUser("ADMIN", admin)).toBe(false);
    expect(canImpersonateUser("ADMIN", superAdmin)).toBe(false);
    expect(canImpersonateUser("SUPER_ADMIN", admin)).toBe(false);
    expect(canImpersonateUser("SUPER_ADMIN", superAdmin)).toBe(false);
  });

  test("self is blocked", () => {
    expect(canImpersonateUser("ADMIN", self)).toBe(false);
  });

  test("non-admin-tier targets are allowed", () => {
    expect(canImpersonateUser("ADMIN", arbiter)).toBe(true);
    expect(canImpersonateUser("SUPER_ADMIN", player)).toBe(true);
  });
});

describe("canDeleteUser", () => {
  test("never self or the system admin", () => {
    expect(canDeleteUser("SUPER_ADMIN", self)).toBe(false);
    expect(canDeleteUser("SUPER_ADMIN", systemAdmin)).toBe(false);
  });

  test("plain ADMIN cannot delete admin-tier rows", () => {
    expect(canDeleteUser("ADMIN", admin)).toBe(false);
    expect(canDeleteUser("ADMIN", superAdmin)).toBe(false);
  });

  test("SUPER_ADMIN can delete a (non-self, non-system) admin-tier row", () => {
    expect(canDeleteUser("SUPER_ADMIN", admin)).toBe(true);
  });

  test("both tiers can delete ARBITER/PLAYER rows", () => {
    expect(canDeleteUser("ADMIN", arbiter)).toBe(true);
    expect(canDeleteUser("SUPER_ADMIN", player)).toBe(true);
  });
});

describe("canResetPassword", () => {
  test("self is blocked (API sends the admin to /forgot-password)", () => {
    expect(canResetPassword("ADMIN", self)).toBe(false);
  });

  test("plain ADMIN cannot reset admin-tier passwords (escalation via fallbackUrl)", () => {
    expect(canResetPassword("ADMIN", admin)).toBe(false);
    expect(canResetPassword("ADMIN", superAdmin)).toBe(false);
  });

  test("SUPER_ADMIN can reset another admin's password", () => {
    expect(canResetPassword("SUPER_ADMIN", admin)).toBe(true);
  });

  test("both tiers can reset ARBITER/PLAYER passwords", () => {
    expect(canResetPassword("ADMIN", arbiter)).toBe(true);
    expect(canResetPassword("SUPER_ADMIN", player)).toBe(true);
  });
});

describe("canManageTokens", () => {
  // Mirrors resolveAdminTokenTarget (src/lib/api-token/admin-target.ts).
  test("self is always allowed for admin-tier callers (unlike reset-password)", () => {
    expect(canManageTokens("ADMIN", self)).toBe(true);
    expect(canManageTokens("SUPER_ADMIN", { ...superAdmin, isSelf: true })).toBe(true);
  });

  test("plain ADMIN cannot manage another admin-tier user's tokens", () => {
    expect(canManageTokens("ADMIN", admin)).toBe(false);
    expect(canManageTokens("ADMIN", superAdmin)).toBe(false);
    expect(canManageTokens("ADMIN", systemAdmin)).toBe(false);
  });

  test("SUPER_ADMIN can manage admin-tier tokens, including the system admin", () => {
    expect(canManageTokens("SUPER_ADMIN", admin)).toBe(true);
    expect(canManageTokens("SUPER_ADMIN", superAdmin)).toBe(true);
    expect(canManageTokens("SUPER_ADMIN", systemAdmin)).toBe(true);
  });

  test("both admin tiers can manage ARBITER/PLAYER tokens", () => {
    expect(canManageTokens("ADMIN", arbiter)).toBe(true);
    expect(canManageTokens("ADMIN", player)).toBe(true);
    expect(canManageTokens("SUPER_ADMIN", arbiter)).toBe(true);
  });

  test("non-admin callers get nothing (defensive default; API answers 403)", () => {
    expect(canManageTokens("ARBITER", player)).toBe(false);
    expect(canManageTokens("PLAYER", { ...player, isSelf: true })).toBe(false);
    expect(canManageTokens("", player)).toBe(false);
  });
});
