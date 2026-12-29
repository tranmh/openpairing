/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { tournamentAuditEvent: { create: vi.fn().mockResolvedValue({ id: "e0" }) } },
}));

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit/log";
import { systemActor, userActor, portalActor } from "@/lib/audit/actor";

const create = db.tournamentAuditEvent.create as ReturnType<typeof vi.fn>;

describe("logAudit (new actor/diff signature)", () => {
  beforeEach(() => create.mockClear());

  test("computes severity from the registry; caller does not pass it", async () => {
    await logAudit({
      tournamentId: "t1",
      actor: userActor("u1"),
      type: "RESULT_OVERRIDDEN",
      entity: { type: "pairing", id: "round:5,board:3" },
      before: { result: "DRAW" },
      after: { result: "WHITE_WIN" },
    });
    expect(create).toHaveBeenCalledTimes(1);
    const arg = create.mock.calls[0][0];
    expect(arg.data.severity).toBe("CRITICAL");
    expect(arg.data.type).toBe("RESULT_OVERRIDDEN");
    expect(arg.data.actorKind).toBe("USER");
    expect(arg.data.actorUserId).toBe("u1");
    expect(arg.data.actorLabel).toBeNull();
    expect(arg.data.entityType).toBe("pairing");
    expect(arg.data.entityId).toBe("round:5,board:3");
  });

  test("only changed fields land in payload.before/after (diff)", async () => {
    await logAudit({
      tournamentId: "t1",
      actor: userActor("u1"),
      type: "PLAYER_UPDATED",
      entity: { type: "player", id: "p1" },
      before: { name: "Alice", rating: 1800, active: true },
      after: { name: "Alice", rating: 1850, active: true },
    });
    const arg = create.mock.calls[0][0];
    expect(arg.data.payload.before).toEqual({ rating: 1800 });
    expect(arg.data.payload.after).toEqual({ rating: 1850 });
  });

  test("SYSTEM actor stores actorKind=SYSTEM, actorUserId=null, actorLabel=jobName", async () => {
    await logAudit({
      tournamentId: "t1",
      actor: systemActor("dwz-cron"),
      type: "SYSTEM_DWZ_SYNC",
      meta: { listId: "rl-1", updated: 42 },
    });
    const arg = create.mock.calls[0][0];
    expect(arg.data.actorKind).toBe("SYSTEM");
    expect(arg.data.actorUserId).toBeNull();
    expect(arg.data.actorLabel).toBe("dwz-cron");
    expect(arg.data.payload.meta).toEqual({ listId: "rl-1", updated: 42 });
  });

  test("PORTAL_PLAYER actor stores hashed email in actorLabel, never the email", async () => {
    await logAudit({
      tournamentId: "t1",
      actor: portalActor("alice@example.com"),
      type: "DISPUTE_OPENED",
      meta: { reason: "wrong-result" },
    });
    const arg = create.mock.calls[0][0];
    expect(arg.data.actorKind).toBe("PORTAL_PLAYER");
    expect(arg.data.actorUserId).toBeNull();
    expect(arg.data.actorLabel).toMatch(/^[0-9a-f]{12}$/);
    expect(JSON.stringify(arg)).not.toContain("alice@example.com");
  });

  test("after-only (creation): the full `after` object is stored verbatim, not diffed", async () => {
    await logAudit({
      tournamentId: "t1",
      actor: userActor("u1"),
      type: "PLAYER_ADDED",
      entity: { type: "player", id: "p9" },
      after: { name: "New", rating: 1500 },
    });
    const arg = create.mock.calls[0][0];
    expect(arg.data.payload.before).toBeUndefined();
    expect(arg.data.payload.after).toEqual({ name: "New", rating: 1500 });
  });

  test("before-only (deletion): the full `before` object is stored verbatim, not diffed", async () => {
    await logAudit({
      tournamentId: "t1",
      actor: userActor("u1"),
      type: "PLAYER_REMOVED",
      entity: { type: "player", id: "p9" },
      before: { name: "Gone", rating: 1400 },
    });
    const arg = create.mock.calls[0][0];
    expect(arg.data.payload.after).toBeUndefined();
    expect(arg.data.payload.before).toEqual({ name: "Gone", rating: 1400 });
  });

  test("neither before/after/meta supplied: payload is an empty object, not undefined", async () => {
    await logAudit({
      tournamentId: "t1",
      actor: userActor("u1"),
      type: "TOURNAMENT_DELETED",
    });
    const arg = create.mock.calls[0][0];
    expect(arg.data.payload).toEqual({});
  });

  test("uses a transaction client when provided", async () => {
    const txCreate = vi.fn().mockResolvedValue({ id: "e9" });
    const tx = { tournamentAuditEvent: { create: txCreate } } as never;
    await logAudit(
      {
        tournamentId: "t1",
        actor: userActor("u1"),
        type: "PLAYER_ADDED",
        entity: { type: "player", id: "p9" },
        after: { name: "New", rating: 1500 },
      },
      tx,
    );
    expect(txCreate).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });
});

describe("logAudit (legacy signature, backwards compat)", () => {
  beforeEach(() => create.mockClear());

  test("accepts the pre-existing { actorUserId, payload } shape", async () => {
    await logAudit({
      tournamentId: "t1",
      actorUserId: "u1",
      type: "RATING_UPDATED_MANUALLY",
      payload: { playerId: "p1", fields: { ratingNational: { old: 1500, new: 1550 } } },
    });
    const arg = create.mock.calls[0][0];
    expect(arg.data.actorUserId).toBe("u1");
    expect(arg.data.actorKind).toBe("USER");
    expect(arg.data.payload).toEqual({
      playerId: "p1",
      fields: { ratingNational: { old: 1500, new: 1550 } },
    });
  });
});
