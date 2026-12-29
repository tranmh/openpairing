import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    user: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { resolveAdminRecipients } from "../admin-recipients";

const mockFindMany = vi.mocked(db.user.findMany);

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.ADMIN_NOTIFICATION_EMAIL;
});

describe("resolveAdminRecipients", () => {
  test("uses ADMIN_NOTIFICATION_EMAIL when set (single address)", async () => {
    process.env.ADMIN_NOTIFICATION_EMAIL = "ops@example.com";
    const out = await resolveAdminRecipients();
    expect(out).toEqual(["ops@example.com"]);
    // DB not consulted when env override is present.
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("splits comma-separated ADMIN_NOTIFICATION_EMAIL into multiple", async () => {
    process.env.ADMIN_NOTIFICATION_EMAIL = "ops@example.com,sre@example.com";
    const out = await resolveAdminRecipients();
    expect(out).toEqual(["ops@example.com", "sre@example.com"]);
  });

  test("trims whitespace in comma-separated values", async () => {
    process.env.ADMIN_NOTIFICATION_EMAIL = " ops@example.com ,  sre@example.com ";
    const out = await resolveAdminRecipients();
    expect(out).toEqual(["ops@example.com", "sre@example.com"]);
  });

  test("falls back to SUPER_ADMIN emails when env is unset", async () => {
    mockFindMany.mockResolvedValue([
      { email: "su1@example.com" },
      { email: "su2@example.com" },
    ] as never);
    const out = await resolveAdminRecipients();
    expect(out).toEqual(["su1@example.com", "su2@example.com"]);
    expect(mockFindMany).toHaveBeenCalledWith({
      where: { role: "SUPER_ADMIN" },
      select: { email: true },
    });
  });

  test("returns [] when env unset and no SUPER_ADMIN rows exist", async () => {
    mockFindMany.mockResolvedValue([] as never);
    const out = await resolveAdminRecipients();
    expect(out).toEqual([]);
  });

  test("returns [] when DB throws (never crashes the caller)", async () => {
    mockFindMany.mockRejectedValue(new Error("db gone"));
    const out = await resolveAdminRecipients();
    expect(out).toEqual([]);
  });

  test("does not dedupe a repeated address in ADMIN_NOTIFICATION_EMAIL (documented, not a bug: sendEmail's `to` just carries the duplicate through, and the DB path can never produce one — User.email is @unique in prisma/schema.prisma)", async () => {
    process.env.ADMIN_NOTIFICATION_EMAIL = "ops@example.com,ops@example.com";
    const out = await resolveAdminRecipients();
    expect(out).toEqual(["ops@example.com", "ops@example.com"]);
  });

  test("env override is taken even when DB has SUPER_ADMIN rows", async () => {
    process.env.ADMIN_NOTIFICATION_EMAIL = "operator@example.com";
    mockFindMany.mockResolvedValue([
      { email: "su1@example.com" },
    ] as never);
    const out = await resolveAdminRecipients();
    expect(out).toEqual(["operator@example.com"]);
    expect(mockFindMany).not.toHaveBeenCalled();
  });
});
