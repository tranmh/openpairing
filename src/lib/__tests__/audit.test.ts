/// <reference types="vitest/globals" />
import { describe, test, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournamentAuditEvent: {
      create: vi.fn().mockResolvedValue({ id: "ev1" }),
    },
  },
}));

import { db } from "@/lib/db";
import { logAudit, AUDIT_SAMPLE_CAP } from "@/lib/audit";

describe("logAudit", () => {
  test("writes through the default db client when no tx is given", async () => {
    await logAudit({
      tournamentId: "t1",
      actorUserId: "u1",
      type: "RATING_UPDATED_MANUALLY",
      payload: {
        playerId: "p1",
        fields: { ratingNational: { old: 1500, new: 1550 } },
      },
    });

    expect(db.tournamentAuditEvent.create).toHaveBeenCalledWith({
      data: {
        tournamentId: "t1",
        actorKind: "USER",
        actorUserId: "u1",
        actorLabel: null,
        entityType: null,
        entityId: null,
        severity: "NOTICE",
        type: "RATING_UPDATED_MANUALLY",
        payload: {
          playerId: "p1",
          fields: { ratingNational: { old: 1500, new: 1550 } },
        },
      },
    });
  });

  test("writes through a transaction client when one is provided", async () => {
    const txCreate = vi.fn().mockResolvedValue({ id: "ev2" });
    const tx = { tournamentAuditEvent: { create: txCreate } } as never;

    await logAudit(
      {
        tournamentId: "t2",
        actorUserId: "u2",
        type: "STARTING_RANK_REGENERATED",
        payload: { ranks: [{ playerId: "p1", old: 1, new: 2 }], reason: "manual" },
      },
      tx,
    );

    expect(txCreate).toHaveBeenCalledTimes(1);
    expect(txCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: "STARTING_RANK_REGENERATED" }),
      }),
    );
  });

  test("AUDIT_SAMPLE_CAP is set to a reasonable value (≤ 100)", () => {
    // The cap exists to keep audit rows from blowing up on very large rating
    // refreshes — guard against accidental bumps.
    expect(AUDIT_SAMPLE_CAP).toBeGreaterThan(0);
    expect(AUDIT_SAMPLE_CAP).toBeLessThanOrEqual(100);
  });
});
