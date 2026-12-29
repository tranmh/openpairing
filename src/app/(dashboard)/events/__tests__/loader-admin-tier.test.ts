import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { event: { findMany: vi.fn(), count: vi.fn() } },
}));

import { db } from "@/lib/db";
import { loadEventsPage } from "../loader";

const mockFindMany = vi.mocked(db.event.findMany);
const mockCount = vi.mocked(db.event.count);

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([] as never);
  mockCount.mockResolvedValue(0);
});

async function whereFor(role: string) {
  await loadEventsPage({ role, userId: "u1", page: 1 });
  return (mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
}

describe("loadEventsPage — admin-tier scope", () => {
  test("SUPER_ADMIN sees all events (superset of ADMIN)", async () => {
    expect(await whereFor("SUPER_ADMIN")).toEqual({});
  });

  test("ADMIN sees all events", async () => {
    expect(await whereFor("ADMIN")).toEqual({});
  });

  test("ARBITER sees only own events", async () => {
    expect(await whereFor("ARBITER")).toEqual({ createdById: "u1" });
  });
});
