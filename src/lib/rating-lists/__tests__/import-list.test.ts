import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    ratingList: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    ratingListEntry: {
      createMany: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { upsertRatingList } from "../import-list";
import type { ParsedRatingEntry } from "../fide-parser";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockFindFirst = db.ratingList.findFirst as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockCreate = db.ratingList.create as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockUpdate = db.ratingList.update as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockDelete = db.ratingList.delete as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockCreateMany = db.ratingListEntry.createMany as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockDeleteMany = db.ratingList.deleteMany as any;

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateMany.mockResolvedValue({ count: 0 });
  mockDeleteMany.mockResolvedValue({ count: 0 });
});

function entry(overrides: Partial<ParsedRatingEntry> = {}): ParsedRatingEntry {
  return {
    name: "Test,Player",
    title: null,
    rating: 1500,
    fideId: null,
    nationalId: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    kFactor: null,
    ...overrides,
  } as ParsedRatingEntry;
}

describe("upsertRatingList", () => {
  describe("no existing row (fresh import)", () => {
    test("creates → inserts → updates → does not delete", async () => {
      const order: string[] = [];
      mockFindFirst.mockResolvedValue(null);
      mockCreate.mockImplementation(async () => {
        order.push("create");
        return { id: "new-id", type: "FIDE_STANDARD", validityPeriod: "2026-04", playerCount: 0 };
      });
      mockCreateMany.mockImplementation(async () => {
        order.push("insert");
        return { count: 1 };
      });
      mockUpdate.mockImplementation(async () => {
        order.push("update");
        return { id: "new-id", type: "FIDE_STANDARD", validityPeriod: "2026-04", playerCount: 1 };
      });

      const result = await upsertRatingList({
        type: "FIDE_STANDARD",
        validityPeriod: "2026-04",
        entries: [entry()],
      });

      expect(order).toEqual(["create", "insert", "update"]);
      expect(mockDelete).not.toHaveBeenCalled();
      expect(result.playerCount).toBe(1);
    });
  });

  describe("existing complete row (replace flow)", () => {
    test("CRITICAL: delete of old row happens AFTER new row's update — atomic swap", async () => {
      const order: string[] = [];
      mockFindFirst.mockResolvedValue({
        id: "old-id", type: "FIDE_STANDARD", validityPeriod: "2026-04", playerCount: 100,
      });
      mockCreate.mockImplementation(async () => {
        order.push("create-new");
        return { id: "new-id", type: "FIDE_STANDARD", validityPeriod: "2026-04", playerCount: 0 };
      });
      mockCreateMany.mockImplementation(async () => {
        order.push("insert-new");
        return { count: 1 };
      });
      mockUpdate.mockImplementation(async () => {
        order.push("update-new-visible");
        return { id: "new-id", type: "FIDE_STANDARD", validityPeriod: "2026-04", playerCount: 1 };
      });
      mockDelete.mockImplementation(async () => {
        order.push("delete-old");
        return { id: "old-id" };
      });

      await upsertRatingList({
        type: "FIDE_STANDARD",
        validityPeriod: "2026-04",
        entries: [entry()],
      });

      // The old (still-complete) row must remain visible until the new row's
      // playerCount has been bumped above zero. Otherwise users searching
      // during the import window see zero results.
      expect(order).toEqual([
        "create-new",
        "insert-new",
        "update-new-visible",
        "delete-old",
      ]);
      expect(mockDelete).toHaveBeenCalledWith({ where: { id: "old-id" } });
    });

    test("does not delete the old row if insert fails — old data preserved", async () => {
      mockFindFirst.mockResolvedValue({
        id: "old-id", type: "FIDE_STANDARD", validityPeriod: "2026-04", playerCount: 100,
      });
      mockCreate.mockResolvedValue({
        id: "new-id", type: "FIDE_STANDARD", validityPeriod: "2026-04", playerCount: 0,
      });
      mockCreateMany.mockRejectedValue(new Error("DB write error"));

      await expect(
        upsertRatingList({
          type: "FIDE_STANDARD",
          validityPeriod: "2026-04",
          entries: [entry()],
        }),
      ).rejects.toThrow("DB write error");

      // The old complete row must survive an insert failure so users still
      // see the previous data while the partial new row sits invisible
      // (playerCount=0) waiting for retry.
      expect(mockDelete).not.toHaveBeenCalled();
    });
  });

  describe("existing partial row (resume flow)", () => {
    test("reuses the partial row's id and never calls delete", async () => {
      mockFindFirst.mockResolvedValue({
        id: "partial-id", type: "FIDE_STANDARD", validityPeriod: "2026-04", playerCount: 0,
      });
      mockCreateMany.mockResolvedValue({ count: 1 });
      mockUpdate.mockResolvedValue({
        id: "partial-id", type: "FIDE_STANDARD", validityPeriod: "2026-04", playerCount: 1,
      });

      await upsertRatingList({
        type: "FIDE_STANDARD",
        validityPeriod: "2026-04",
        entries: [entry()],
      });

      expect(mockCreate).not.toHaveBeenCalled();
      expect(mockDelete).not.toHaveBeenCalled();
      // Insert and update both target the existing partial id.
      expect(mockUpdate).toHaveBeenCalledWith({
        where: { id: "partial-id" },
        data: { playerCount: 1 },
      });
      const insertCall = mockCreateMany.mock.calls[0][0];
      const inserted = insertCall.data as { ratingListId: string }[];
      expect(inserted.every((r) => r.ratingListId === "partial-id")).toBe(true);
    });
  });

  describe("null validityPeriod", () => {
    test("never queries findFirst — always creates a new row", async () => {
      mockCreate.mockResolvedValue({
        id: "new-id", type: "NATIONAL", validityPeriod: null, playerCount: 0,
      });
      mockUpdate.mockResolvedValue({
        id: "new-id", type: "NATIONAL", validityPeriod: null, playerCount: 1,
      });

      await upsertRatingList({
        type: "NATIONAL",
        validityPeriod: null,
        entries: [entry()],
      });

      expect(mockFindFirst).not.toHaveBeenCalled();
      expect(mockCreate).toHaveBeenCalled();
      expect(mockDelete).not.toHaveBeenCalled();
    });

    test("FIDE type: replaces older null-period lists of the same type AFTER the new one is visible", async () => {
      // User report: four indistinguishable "FIDE Blitz" rows in the
      // update-ratings dropdown — every null-period upload appended a new
      // list forever. Null-period FIDE imports must keep only the newest.
      const order: string[] = [];
      mockCreate.mockImplementation(async () => {
        order.push("create");
        return { id: "new-id", type: "FIDE_BLITZ", validityPeriod: null, playerCount: 0 };
      });
      mockUpdate.mockImplementation(async () => {
        order.push("update-visible");
        return { id: "new-id", type: "FIDE_BLITZ", validityPeriod: null, playerCount: 1 };
      });
      mockDeleteMany.mockImplementation(async () => {
        order.push("delete-older");
        return { count: 3 };
      });

      await upsertRatingList({
        type: "FIDE_BLITZ",
        validityPeriod: null,
        entries: [entry()],
      });

      expect(mockDeleteMany).toHaveBeenCalledWith({
        where: { type: "FIDE_BLITZ", validityPeriod: null, id: { not: "new-id" } },
      });
      expect(order).toEqual(["create", "update-visible", "delete-older"]);
    });

    test("NATIONAL type keeps accumulating — several custom lists side by side are legitimate", async () => {
      mockCreate.mockResolvedValue({
        id: "new-id", type: "NATIONAL", validityPeriod: null, playerCount: 0,
      });
      mockUpdate.mockResolvedValue({
        id: "new-id", type: "NATIONAL", validityPeriod: null, playerCount: 1,
      });

      await upsertRatingList({
        type: "NATIONAL",
        validityPeriod: null,
        entries: [entry()],
      });

      expect(mockDeleteMany).not.toHaveBeenCalled();
    });
  });
});
