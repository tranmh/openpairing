import { describe, it, expect, beforeEach } from "vitest";
import { makeUnsubscribeToken } from "../email/preferences";
import { signPayload, type ProfileExportPayload } from "../profile/export";
import { generateErasureSignature } from "../profile/erasure";

/**
 * Security regression guard: in production, every code path that signs a
 * trust-bearing token must FAIL CLOSED when its HMAC secret is unset,
 * never silently fall back to a constant. A misconfigured prod deploy
 * with no NEXTAUTH_SECRET previously signed unsubscribe / profile-export /
 * profile-erasure tokens with publicly-known constants ("dev-*-secret"),
 * making them forgeable by anyone.
 *
 * The signing modules read env lazily inside getSecret(), so each test can
 * mutate process.env without re-importing — no module cache busting needed.
 */

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_NEXTAUTH = process.env.NEXTAUTH_SECRET;
const ORIGINAL_UNSUB = process.env.UNSUBSCRIBE_SECRET;

// @types/node types process.env.NODE_ENV as a read-only literal; these tests
// deliberately mutate it, so write through a widened view.
const env = process.env as Record<string, string | undefined>;

beforeEach(() => {
  env.NODE_ENV = ORIGINAL_NODE_ENV;
  if (ORIGINAL_NEXTAUTH === undefined) delete process.env.NEXTAUTH_SECRET;
  else process.env.NEXTAUTH_SECRET = ORIGINAL_NEXTAUTH;
  if (ORIGINAL_UNSUB === undefined) delete process.env.UNSUBSCRIBE_SECRET;
  else process.env.UNSUBSCRIBE_SECRET = ORIGINAL_UNSUB;
});

describe("HMAC secrets fail closed in production", () => {
  it("makeUnsubscribeToken throws when NEXTAUTH_SECRET is missing in production", () => {
    env.NODE_ENV = "production";
    delete process.env.NEXTAUTH_SECRET;
    delete process.env.UNSUBSCRIBE_SECRET;
    expect(() => makeUnsubscribeToken("a@b.com", "ALL")).toThrow();
  });

  it("profile/export.signPayload throws when NEXTAUTH_SECRET is missing in production", () => {
    env.NODE_ENV = "production";
    delete process.env.NEXTAUTH_SECRET;
    const payload: ProfileExportPayload = {
      schemaVersion: 1,
      generatedAt: "now",
      profileKey: "k",
      profile: null,
      players: [],
      tournaments: [],
      highlights: [],
      badges: [],
      disputes: [],
      emails: [],
    };
    expect(() => signPayload(payload)).toThrow();
  });

  it("profile/erasure.generateErasureSignature throws when NEXTAUTH_SECRET is missing in production", () => {
    env.NODE_ENV = "production";
    delete process.env.NEXTAUTH_SECRET;
    expect(() => generateErasureSignature("key", new Date())).toThrow();
  });

  it("dev-mode fallback still works (so local dev doesn't require the env)", () => {
    env.NODE_ENV = "development";
    delete process.env.NEXTAUTH_SECRET;
    delete process.env.UNSUBSCRIBE_SECRET;
    expect(() => makeUnsubscribeToken("a@b.com", "ALL")).not.toThrow();
  });
});
