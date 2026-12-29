import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    adminAuditEvent: { create: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { logAdminAudit } from "../admin-log";

const mockedCreate = vi.mocked(db.adminAuditEvent.create);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("logAdminAudit", () => {
  test("writes an AdminAuditEvent row with denormalized actor/target emails", async () => {
    await logAdminAudit({
      type: "USER_ROLE_CHANGED",
      actor: { id: "su-1", email: "su@example.com" },
      target: { id: "u-2", email: "u2@example.com" },
      payload: { before: { role: "ARBITER" }, after: { role: "ADMIN" } },
    });

    expect(mockedCreate).toHaveBeenCalledOnce();
    const { data } = mockedCreate.mock.calls[0][0];
    expect(data).toMatchObject({
      type: "USER_ROLE_CHANGED",
      actorUserId: "su-1",
      actorEmail: "su@example.com",
      targetUserId: "u-2",
      targetEmail: "u2@example.com",
      payload: { before: { role: "ARBITER" }, after: { role: "ADMIN" } },
    });
  });

  test("target is optional and payload defaults to an empty object", async () => {
    await logAdminAudit({
      type: "USER_CREATED",
      actor: { id: "a-1", email: "a@example.com" },
    });

    const { data } = mockedCreate.mock.calls[0][0];
    expect(data.targetUserId).toBeNull();
    expect(data.targetEmail).toBeNull();
    expect(data.payload).toEqual({});
  });

  test("uses the passed transaction client instead of the singleton", async () => {
    const tx = { adminAuditEvent: { create: vi.fn() } };
    await logAdminAudit(
      {
        type: "USER_DELETED",
        actor: { id: "a-1", email: "a@example.com" },
        target: { id: "gone-1", email: "gone@example.com" },
      },
      tx as never,
    );

    expect(tx.adminAuditEvent.create).toHaveBeenCalledOnce();
    expect(mockedCreate).not.toHaveBeenCalled();
  });
});
