import { describe, it, expect } from "vitest";
import {
  apiTokenCreateSchema,
  apiTokenPublicSelect,
  serializeApiToken,
} from "../api-token";

describe("apiTokenCreateSchema", () => {
  it("applies defaults", () => {
    expect(apiTokenCreateSchema.parse({ name: "  CI  " })).toEqual({
      name: "CI",
      scope: "READ",
      allowDestructive: false,
      expiresInDays: null,
    });
  });

  it("accepts READ_WRITE + destructive + 365 days", () => {
    const r = apiTokenCreateSchema.safeParse({
      name: "x",
      scope: "READ_WRITE",
      allowDestructive: true,
      expiresInDays: 365,
    });
    expect(r.success).toBe(true);
  });

  it("rejects allowDestructive without READ_WRITE", () => {
    const r = apiTokenCreateSchema.safeParse({ name: "x", allowDestructive: true });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].path).toEqual(["allowDestructive"]);
  });

  it("bounds name and expiry", () => {
    expect(apiTokenCreateSchema.safeParse({ name: "" }).success).toBe(false);
    expect(apiTokenCreateSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(apiTokenCreateSchema.safeParse({ name: "x".repeat(80) }).success).toBe(true);
    expect(apiTokenCreateSchema.safeParse({ name: "x".repeat(81) }).success).toBe(false);
    expect(apiTokenCreateSchema.safeParse({ name: "x", expiresInDays: 0 }).success).toBe(false);
    expect(apiTokenCreateSchema.safeParse({ name: "x", expiresInDays: 1.5 }).success).toBe(false);
    expect(apiTokenCreateSchema.safeParse({ name: "x", expiresInDays: 366 }).success).toBe(false);
  });
});

describe("serializeApiToken", () => {
  it("never includes tokenHash, even if the row carries it", () => {
    const row = {
      id: "t",
      name: "n",
      tokenPrefix: "opk_abcdef",
      tokenHash: "secret-hash",
      scope: "READ" as const,
      allowDestructive: false,
      expiresAt: new Date("2026-01-01T00:00:00Z"),
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date("2025-12-01T00:00:00Z"),
    };
    const out = serializeApiToken(row, new Date("2026-02-01T00:00:00Z"));
    expect(JSON.stringify(out)).not.toContain("secret-hash");
    expect(out).toEqual({
      id: "t",
      name: "n",
      prefix: "opk_abcdef",
      scope: "READ",
      allowDestructive: false,
      status: "expired",
      expiresAt: "2026-01-01T00:00:00.000Z",
      lastUsedAt: null,
      revokedAt: null,
      createdAt: "2025-12-01T00:00:00.000Z",
    });
  });

  it("the public select never asks for the hash", () => {
    expect("tokenHash" in apiTokenPublicSelect).toBe(false);
  });
});
