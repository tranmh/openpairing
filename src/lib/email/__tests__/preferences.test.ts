import { describe, it, expect, beforeEach } from "vitest";
import { makeUnsubscribeToken, verifyUnsubscribeToken, makeUnsubscribeUrl } from "../preferences";

beforeEach(() => {
  // Pin the secret so tests are deterministic across runs
  process.env.UNSUBSCRIBE_SECRET = "test-secret";
});

describe("preferences token round-trip", () => {
  it("verify(make(email, kind)) returns original payload", () => {
    const token = makeUnsubscribeToken("anna@example.com", "REMINDER");
    const payload = verifyUnsubscribeToken(token);
    expect(payload).toEqual({ email: "anna@example.com", kind: "REMINDER" });
  });

  it("returns null for empty token", () => {
    expect(verifyUnsubscribeToken("")).toBeNull();
  });

  it("returns null for malformed token", () => {
    expect(verifyUnsubscribeToken("not-base64-and-not-three-parts")).toBeNull();
  });

  it("returns null when signature does not match (tampered email)", () => {
    const token = makeUnsubscribeToken("anna@example.com", "REMINDER");
    // Decode → tamper email → re-encode without resigning
    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const [, kind, sig] = decoded.split("|");
    const tampered = Buffer.from(`evil@example.com|${kind}|${sig}`).toString("base64url");
    expect(verifyUnsubscribeToken(tampered)).toBeNull();
  });

  it("returns null when signed with a different secret", () => {
    process.env.UNSUBSCRIBE_SECRET = "secret-A";
    const token = makeUnsubscribeToken("anna@example.com", "REMINDER");
    process.env.UNSUBSCRIBE_SECRET = "secret-B";
    expect(verifyUnsubscribeToken(token)).toBeNull();
  });
});

describe("makeUnsubscribeUrl", () => {
  it("includes the token in the query string", () => {
    const url = makeUnsubscribeUrl("https://example.com", "anna@example.com", "REMINDER");
    expect(url).toMatch(/^https:\/\/example\.com\/public\/email-preferences\?token=/);
  });

  it("URL-encodes the token", () => {
    const url = makeUnsubscribeUrl("https://example.com", "anna@example.com", "ALL");
    const params = new URL(url).searchParams;
    expect(params.get("token")).toBeTruthy();
  });
});
