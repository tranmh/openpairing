import { describe, it, expect } from "vitest";
import crypto from "crypto";
import {
  API_TOKEN_PREFIX,
  API_TOKEN_REGEX,
  MAX_ACTIVE_TOKENS_PER_USER,
  MAX_EXPIRY_DAYS,
  generateApiToken,
  hashApiToken,
  looksLikeApiToken,
  tokenStatus,
} from "../token";

describe("generateApiToken", () => {
  it("produces opk_ + 64 hex, sha256 hash and a short display prefix", () => {
    const t = generateApiToken();
    expect(t.plaintext.startsWith(API_TOKEN_PREFIX)).toBe(true);
    expect(t.plaintext).toMatch(API_TOKEN_REGEX);
    expect(t.hash).toBe(crypto.createHash("sha256").update(t.plaintext).digest("hex"));
    expect(t.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(t.prefix).toBe(t.plaintext.slice(0, 10));
    expect(t.prefix).toMatch(/^opk_[0-9a-f]{6}$/);
  });

  it("is random per call", () => {
    const a = generateApiToken();
    const b = generateApiToken();
    expect(a.plaintext).not.toBe(b.plaintext);
    expect(a.hash).not.toBe(b.hash);
  });
});

describe("hashApiToken", () => {
  it("is deterministic and never echoes the plaintext", () => {
    const p = `opk_${"a".repeat(64)}`;
    expect(hashApiToken(p)).toBe(hashApiToken(p));
    expect(hashApiToken(p)).not.toContain("opk_");
  });
});

describe("looksLikeApiToken", () => {
  it("accepts the exact shape only", () => {
    expect(looksLikeApiToken(`opk_${"0".repeat(64)}`)).toBe(true);
    expect(looksLikeApiToken(`opk_${"0".repeat(63)}`)).toBe(false);
    expect(looksLikeApiToken(`opk_${"0".repeat(65)}`)).toBe(false);
    expect(looksLikeApiToken(`opk_${"G".repeat(64)}`)).toBe(false);
    expect(looksLikeApiToken(`opk_${"A".repeat(64)}`)).toBe(false);
    expect(looksLikeApiToken(`xyz_${"0".repeat(64)}`)).toBe(false);
    expect(looksLikeApiToken("")).toBe(false);
    expect(looksLikeApiToken(null)).toBe(false);
    expect(looksLikeApiToken(undefined)).toBe(false);
  });
});

describe("tokenStatus", () => {
  const now = new Date("2026-11-07T12:00:00Z");
  it("active when neither revoked nor expired", () => {
    expect(tokenStatus({ revokedAt: null, expiresAt: null }, now)).toBe("active");
    expect(
      tokenStatus({ revokedAt: null, expiresAt: new Date("2026-11-08T00:00:00Z") }, now),
    ).toBe("active");
  });
  it("expired at or after expiresAt", () => {
    expect(tokenStatus({ revokedAt: null, expiresAt: now }, now)).toBe("expired");
    expect(
      tokenStatus({ revokedAt: null, expiresAt: new Date("2026-11-01T00:00:00Z") }, now),
    ).toBe("expired");
  });
  it("revoked wins over expired", () => {
    expect(
      tokenStatus(
        { revokedAt: new Date("2026-10-01T00:00:00Z"), expiresAt: new Date("2026-11-01T00:00:00Z") },
        now,
      ),
    ).toBe("revoked");
  });
});

describe("limits", () => {
  it("pins the plan's numbers", () => {
    expect(MAX_ACTIVE_TOKENS_PER_USER).toBe(25);
    expect(MAX_EXPIRY_DAYS).toBe(365);
  });
});
