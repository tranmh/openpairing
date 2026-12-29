/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import { redactForPublic } from "@/lib/audit/redact";

describe("redactForPublic", () => {
  test("strips actorUserId and actorLabel, replacing with a role label", () => {
    const ev = {
      id: "e1",
      tournamentId: "t1",
      type: "RESULT_ENTERED" as const,
      severity: "NOTICE" as const,
      actorKind: "USER" as const,
      actorUserId: "u-secret",
      actorLabel: null,
      actor: { id: "u-secret", name: "Alice Arbiter", email: "alice@example.com" },
      entityType: "pairing",
      entityId: "round:5,board:3",
      payload: { before: {}, after: { result: "WHITE_WIN" }, meta: {} },
      createdAt: new Date("2026-05-01T10:00:00Z"),
    };
    const out = redactForPublic(ev);
    expect(out).not.toHaveProperty("actorUserId");
    expect(out).not.toHaveProperty("actor");
    expect(out).not.toHaveProperty("actorLabel");
    expect(out.actorRole).toBe("arbiter");
    expect(out.id).toBe("e1");
    expect(out.type).toBe("RESULT_ENTERED");
  });

  test("maps actorKind=SYSTEM to 'system' and PORTAL_PLAYER to 'player'", () => {
    const sys = redactForPublic({
      id: "e2", tournamentId: "t1", type: "ROUND_GENERATED",
      severity: "NOTICE", actorKind: "SYSTEM", actorUserId: null,
      actorLabel: "dwz-cron", actor: null,
      entityType: null, entityId: null,
      payload: {}, createdAt: new Date(),
    });
    expect(sys.actorRole).toBe("system");

    const portal = redactForPublic({
      id: "e3", tournamentId: "t1", type: "DISPUTE_OPENED",
      severity: "NOTICE", actorKind: "PORTAL_PLAYER", actorUserId: null,
      actorLabel: "abc123def456", actor: null,
      entityType: null, entityId: null,
      payload: {}, createdAt: new Date(),
    });
    expect(portal.actorRole).toBe("player");
  });

  test("removes fields listed in registry redactFields from the payload", () => {
    const out = redactForPublic({
      id: "e4", tournamentId: "t1", type: "PLAYER_UPDATED",
      severity: "NOTICE", actorKind: "USER", actorUserId: "u1",
      actorLabel: null, actor: { id: "u1", name: "Bob", email: "b@b.com" },
      entityType: "player", entityId: "p1",
      payload: {
        before: { email: "old@example.com", name: "Old Name", rating: 1500 },
        after: { email: "new@example.com", name: "New Name", rating: 1600 },
      },
      createdAt: new Date(),
    });
    // PLAYER_UPDATED has redactFields: ["email", "phone", "birthDate", "address"] in registry
    expect(out.payload.before).not.toHaveProperty("email");
    expect(out.payload.after).not.toHaveProperty("email");
    expect(out.payload.before!.rating).toBe(1500);
    expect(out.payload.after!.rating).toBe(1600);
  });

  test("does not leak the actor's email address anywhere in the redacted output", () => {
    const ev = {
      id: "e5", tournamentId: "t1", type: "RESULT_ENTERED" as const,
      severity: "NOTICE" as const, actorKind: "USER" as const, actorUserId: "u1",
      actorLabel: null,
      actor: { id: "u1", name: "Alice", email: "alice@example.com" },
      entityType: null, entityId: null,
      payload: { meta: { note: "stray @ symbol but not an email" } },
      createdAt: new Date(),
    };
    const json = JSON.stringify(redactForPublic(ev));
    expect(json).not.toContain("alice@example.com");
    expect(json).not.toContain("u1");
  });
});
