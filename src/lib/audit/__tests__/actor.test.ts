/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import { userActor, systemActor, portalActor, hashEmail } from "@/lib/audit/actor";

describe("userActor", () => {
  test("builds a USER actor from a session-like input", () => {
    const a = userActor({ user: { id: "u1" } });
    expect(a).toEqual({ kind: "USER", userId: "u1" });
  });

  test("accepts a bare userId string", () => {
    expect(userActor("u2")).toEqual({ kind: "USER", userId: "u2" });
  });

  test("throws when no id is present", () => {
    expect(() => userActor({ user: {} as never })).toThrow(/userId/);
    expect(() => userActor(null as never)).toThrow(/userId/);
  });
});

describe("systemActor", () => {
  test("builds a SYSTEM actor with a label", () => {
    expect(systemActor("dwz-cron")).toEqual({ kind: "SYSTEM", label: "dwz-cron" });
  });

  test("requires a non-empty label so the source is identifiable", () => {
    expect(() => systemActor("")).toThrow(/label/);
  });
});

describe("portalActor + hashEmail", () => {
  test("portalActor stores a sha256-prefix of the email, never the email itself", () => {
    const a = portalActor("Player@Example.com");
    expect(a.kind).toBe("PORTAL_PLAYER");
    if (a.kind !== "PORTAL_PLAYER") throw new Error("unreachable");
    expect(a.emailHash).toMatch(/^[0-9a-f]{12}$/);
    expect(a.emailHash).not.toContain("@");
    expect(a.emailHash).not.toContain("player");
  });

  test("hashEmail is case-insensitive and trims whitespace", () => {
    expect(hashEmail("a@b.com")).toBe(hashEmail("  A@B.COM  "));
  });

  test("hashEmail is deterministic but not reversible", () => {
    const h1 = hashEmail("alice@example.com");
    const h2 = hashEmail("alice@example.com");
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hashEmail("alice@other.com"));
  });
});
