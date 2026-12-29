import { describe, it, expect, vi, beforeEach } from "vitest";

const mockFindMany = vi.fn();
const mockCount = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    event: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      count: (...a: unknown[]) => mockCount(...a),
    },
  },
}));

import { loadEventsPage, EVENTS_PAGE_SIZE } from "../loader";

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([]);
  mockCount.mockResolvedValue(0);
});

describe("loadEventsPage — pagination", () => {
  it("applies a take cap so admin cannot pull tens of thousands of events", async () => {
    await loadEventsPage({ role: "ADMIN", userId: "u1", page: 1 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.take).toBe(EVENTS_PAGE_SIZE);
  });

  it("computes skip from page=4 and PAGE_SIZE", async () => {
    await loadEventsPage({ role: "ADMIN", userId: "u1", page: 4 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.skip).toBe(3 * EVENTS_PAGE_SIZE);
  });

  it("ADMIN sees all events (where: {})", async () => {
    await loadEventsPage({ role: "ADMIN", userId: "u1", page: 1 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where).toEqual({});
  });

  it("non-ADMIN scoped to createdById", async () => {
    await loadEventsPage({ role: "ARBITER", userId: "u9", page: 1 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.where).toEqual({ createdById: "u9" });
  });

  it("returns total from count()", async () => {
    mockCount.mockResolvedValue(42);
    const result = await loadEventsPage({ role: "ADMIN", userId: "u1", page: 1 });
    expect(result.total).toBe(42);
  });

  it("clamps page < 1 to page 1 (skip=0)", async () => {
    await loadEventsPage({ role: "ADMIN", userId: "u1", page: -3 });
    const args = mockFindMany.mock.calls[0]![0]!;
    expect(args.skip).toBe(0);
  });
});
