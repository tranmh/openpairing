import { describe, it, expect } from "vitest";
import { verifyInviteToken, checkInviteAccess } from "../invite-token";

describe("verifyInviteToken", () => {
  it("returns true for matching tokens", () => {
    expect(verifyInviteToken("abc-123", "abc-123")).toBe(true);
  });

  it("returns false for mismatched tokens", () => {
    expect(verifyInviteToken("abc-123", "abc-456")).toBe(false);
  });

  it("returns false when provided token is null", () => {
    expect(verifyInviteToken(null, "abc-123")).toBe(false);
  });

  it("returns false when provided token is undefined", () => {
    expect(verifyInviteToken(undefined, "abc-123")).toBe(false);
  });

  it("returns false when provided token is empty string", () => {
    expect(verifyInviteToken("", "abc-123")).toBe(false);
  });

  it("returns false when stored token is null", () => {
    expect(verifyInviteToken("abc-123", null)).toBe(false);
  });

  it("returns false when both are null", () => {
    expect(verifyInviteToken(null, null)).toBe(false);
  });

  it("returns false for different-length tokens (no timing leak)", () => {
    expect(verifyInviteToken("short", "a-much-longer-token-value")).toBe(false);
  });

  it("handles UUID-format tokens", () => {
    const token = "550e8400-e29b-41d4-a716-446655440000";
    expect(verifyInviteToken(token, token)).toBe(true);
    expect(verifyInviteToken(token, "550e8400-e29b-41d4-a716-446655440001")).toBe(false);
  });
});

describe("checkInviteAccess", () => {
  it("allows access when tournament is not invite-only", () => {
    const result = checkInviteAccess(
      { isInviteOnly: false, registrationToken: null },
      null
    );
    expect(result).toEqual({ allowed: true });
  });

  it("allows access when not invite-only even with token param", () => {
    const result = checkInviteAccess(
      { isInviteOnly: false, registrationToken: null },
      "some-token"
    );
    expect(result).toEqual({ allowed: true });
  });

  it("allows access with valid invite token", () => {
    const result = checkInviteAccess(
      { isInviteOnly: true, registrationToken: "secret-token" },
      "secret-token"
    );
    expect(result).toEqual({ allowed: true });
  });

  it("rejects access with wrong invite token", () => {
    const result = checkInviteAccess(
      { isInviteOnly: true, registrationToken: "secret-token" },
      "wrong-token"
    );
    expect(result).toEqual({
      allowed: false,
      reason: "Invalid or missing invite token",
    });
  });

  it("rejects access with missing invite token", () => {
    const result = checkInviteAccess(
      { isInviteOnly: true, registrationToken: "secret-token" },
      null
    );
    expect(result).toEqual({
      allowed: false,
      reason: "Invalid or missing invite token",
    });
  });

  it("rejects access when invite-only but token was revoked (null)", () => {
    const result = checkInviteAccess(
      { isInviteOnly: true, registrationToken: null },
      "any-token"
    );
    expect(result).toEqual({
      allowed: false,
      reason: "Registration is currently closed for this invite-only tournament",
    });
  });

  it("rejects access when invite-only, token revoked, no param provided", () => {
    const result = checkInviteAccess(
      { isInviteOnly: true, registrationToken: null },
      undefined
    );
    expect(result).toEqual({
      allowed: false,
      reason: "Registration is currently closed for this invite-only tournament",
    });
  });
});
