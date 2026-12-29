import { describe, expect, it } from "vitest";
import { generateIngestToken, hashIngestToken } from "../ingest-token";

describe("generateIngestToken", () => {
  it("returns a 64-char hex string (32 bytes)", () => {
    const token = generateIngestToken();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is unique across calls (not a fixed/predictable value)", () => {
    const a = generateIngestToken();
    const b = generateIngestToken();
    expect(a).not.toBe(b);
  });
});

describe("hashIngestToken", () => {
  it("is deterministic for the same input", () => {
    const token = generateIngestToken();
    expect(hashIngestToken(token)).toBe(hashIngestToken(token));
  });

  it("produces a 64-char hex sha256 digest", () => {
    expect(hashIngestToken("plaintext")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs for different inputs (no collision on similar tokens)", () => {
    const h1 = hashIngestToken("a".repeat(64));
    const h2 = hashIngestToken("b".repeat(64));
    expect(h1).not.toBe(h2);
  });

  it("never returns the plaintext token itself (stored value must not equal the secret)", () => {
    const token = generateIngestToken();
    expect(hashIngestToken(token)).not.toBe(token);
  });
});
