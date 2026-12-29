import { describe, it, expect, beforeEach } from "vitest";
import { signPayload, verifyPayload, type ProfileExportPayload } from "../export";

beforeEach(() => {
  process.env.NEXTAUTH_SECRET = "test-secret";
});

const samplePayload: ProfileExportPayload = {
  schemaVersion: 1,
  generatedAt: "2026-05-01T00:00:00.000Z",
  profileKey: "fide-12345",
  profile: null,
  players: [],
  tournaments: [],
  highlights: [],
  badges: [],
  disputes: [],
  emails: [],
};

describe("signPayload / verifyPayload", () => {
  it("verifies a freshly signed payload", () => {
    const sig = signPayload(samplePayload);
    expect(verifyPayload({ payload: samplePayload, signature: sig })).toBe(true);
  });

  it("rejects a payload with a tampered field", () => {
    const sig = signPayload(samplePayload);
    const tampered = { ...samplePayload, profileKey: "fide-tampered" };
    expect(verifyPayload({ payload: tampered, signature: sig })).toBe(false);
  });

  it("rejects when signed with a different secret", () => {
    const sig = signPayload(samplePayload);
    process.env.NEXTAUTH_SECRET = "different-secret";
    expect(verifyPayload({ payload: samplePayload, signature: sig })).toBe(false);
  });

  it("two signatures of the same payload are equal", () => {
    expect(signPayload(samplePayload)).toBe(signPayload(samplePayload));
  });

  it("BUG-005: a truncated / length-mismatched signature verifies as false instead of throwing", () => {
    // node:crypto timingSafeEqual throws RangeError when buffer lengths
    // differ — user-supplied signatures are arbitrary strings, so a
    // malformed one must yield `false`, never a crash.
    const sig = signPayload(samplePayload);
    expect(verifyPayload({ payload: samplePayload, signature: sig.slice(0, 10) })).toBe(false);
    expect(verifyPayload({ payload: samplePayload, signature: "" })).toBe(false);
    expect(verifyPayload({ payload: samplePayload, signature: sig + "x" })).toBe(false);
  });
});
