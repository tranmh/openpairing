import { describe, it, expect, beforeEach, vi } from "vitest";

// isOptedOut / setOptedOut / getAllPreferences had ZERO tests before this
// file (preferences.test.ts only covers the pure token round-trip). This
// file also covers getSecret()'s production-vs-dev fallback, which is only
// reachable indirectly through makeUnsubscribeToken/verifyUnsubscribeToken.
const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    emailPreference: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
  },
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));

import {
  isOptedOut,
  setOptedOut,
  getAllPreferences,
  makeUnsubscribeToken,
  verifyUnsubscribeToken,
} from "../preferences";

const ORIGINAL_ENV = { ...process.env };
// @types/node types process.env.NODE_ENV as a read-only literal (see the
// sibling src/lib/__tests__/secret-fallback.test.ts for the same pattern);
// these tests deliberately mutate it, so write through a widened view.
const env = process.env as Record<string, string | undefined>;

beforeEach(() => {
  dbMock.emailPreference.findMany.mockReset();
  dbMock.emailPreference.upsert.mockReset();
  // Restore env keys in place rather than reassigning `process.env` to a fresh
  // object: swapping the reference strands vars that a concurrently-scheduled
  // sibling suite set on the live object (this pool shares one process), which
  // caused an intermittent instrumentation-register failure.
  for (const key of Object.keys(env)) {
    if (!(key in ORIGINAL_ENV)) delete env[key];
  }
  Object.assign(env, ORIGINAL_ENV);
});

describe("isOptedOut", () => {
  it("queries for both the specific kind and the ALL master kill, the address compared case-insensitively", async () => {
    dbMock.emailPreference.findMany.mockResolvedValue([]);
    await isOptedOut("anna@example.com", "REMINDER");
    expect(dbMock.emailPreference.findMany).toHaveBeenCalledWith({
      where: { email: { equals: "anna@example.com", mode: "insensitive" }, kind: { in: ["REMINDER", "ALL"] } },
    });
  });

  it("returns true when the specific-kind row is opted out", async () => {
    dbMock.emailPreference.findMany.mockResolvedValue([
      { email: "anna@example.com", kind: "REMINDER", optedOut: true },
    ]);
    expect(await isOptedOut("anna@example.com", "REMINDER")).toBe(true);
  });

  it("returns true when only the ALL row is opted out", async () => {
    dbMock.emailPreference.findMany.mockResolvedValue([
      { email: "anna@example.com", kind: "REMINDER", optedOut: false },
      { email: "anna@example.com", kind: "ALL", optedOut: true },
    ]);
    expect(await isOptedOut("anna@example.com", "REMINDER")).toBe(true);
  });

  it("returns false when no matching row is opted out", async () => {
    dbMock.emailPreference.findMany.mockResolvedValue([
      { email: "anna@example.com", kind: "REMINDER", optedOut: false },
    ]);
    expect(await isOptedOut("anna@example.com", "REMINDER")).toBe(false);
  });

  it("returns false when there are no preference rows at all", async () => {
    dbMock.emailPreference.findMany.mockResolvedValue([]);
    expect(await isOptedOut("anna@example.com", "REMINDER")).toBe(false);
  });
});

describe("setOptedOut", () => {
  it("upserts on the compound (email, kind) key with matching create/update payloads", async () => {
    dbMock.emailPreference.upsert.mockResolvedValue({});
    await setOptedOut("anna@example.com", "REMINDER", true);
    expect(dbMock.emailPreference.upsert).toHaveBeenCalledWith({
      where: { email_kind: { email: "anna@example.com", kind: "REMINDER" } },
      create: { email: "anna@example.com", kind: "REMINDER", optedOut: true },
      update: { optedOut: true },
    });
  });

  it("can flip a preference back to opted-in (false)", async () => {
    dbMock.emailPreference.upsert.mockResolvedValue({});
    await setOptedOut("anna@example.com", "ALL", false);
    expect(dbMock.emailPreference.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { optedOut: false } }),
    );
  });
});

describe("getAllPreferences", () => {
  it("scopes the query to the given email only", async () => {
    dbMock.emailPreference.findMany.mockResolvedValue([{ kind: "REMINDER", optedOut: true }]);
    const result = await getAllPreferences("anna@example.com");
    expect(dbMock.emailPreference.findMany).toHaveBeenCalledWith({
      where: { email: "anna@example.com" },
    });
    expect(result).toEqual([{ kind: "REMINDER", optedOut: true }]);
  });
});

// NOTE: the production-fail-closed guard (throws with no secret in prod) and
// the dev-mode fallback (doesn't throw with no secret outside prod) for THIS
// SAME makeUnsubscribeToken are already covered by
// src/lib/__tests__/secret-fallback.test.ts (a lib-root cross-cutting suite
// that pins the identical fail-closed contract across preferences.ts,
// profile/export.ts, and profile/erasure.ts together, so a regression in any
// one signer trips one shared suite). Duplicating those two cases here would
// just be the same assertion twice; this block only adds the parts that
// suite does NOT cover — the NEXTAUTH_SECRET fallback chain and the
// succeeds-when-a-secret-IS-set-in-production case.
describe("getSecret() fallback chain (via makeUnsubscribeToken round-trip)", () => {
  it("falls back to NEXTAUTH_SECRET when UNSUBSCRIBE_SECRET is unset", () => {
    delete process.env.UNSUBSCRIBE_SECRET;
    process.env.NEXTAUTH_SECRET = "auth-secret";
    env.NODE_ENV = "development";
    const token = makeUnsubscribeToken("anna@example.com", "REMINDER");
    expect(verifyUnsubscribeToken(token)).toEqual({ email: "anna@example.com", kind: "REMINDER" });
  });

  it("does not throw in production when NEXTAUTH_SECRET (not UNSUBSCRIBE_SECRET) is the only secret set", () => {
    delete process.env.UNSUBSCRIBE_SECRET;
    process.env.NEXTAUTH_SECRET = "prod-secret";
    env.NODE_ENV = "production";
    expect(() => makeUnsubscribeToken("anna@example.com", "REMINDER")).not.toThrow();
  });
});
