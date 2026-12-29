import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { tournament: { findMany: vi.fn(), count: vi.fn() } },
}));

import { db } from "@/lib/db";
import { loadTournamentsPage } from "../load-tournaments-page";

const mockFindMany = vi.mocked(db.tournament.findMany);
const mockCount = vi.mocked(db.tournament.count);

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([] as never);
  mockCount.mockResolvedValue(0);
});

async function whereFor(role: string) {
  await loadTournamentsPage({ role, userId: "u1", page: 1 });
  return (mockFindMany.mock.calls[0][0] as { where: Record<string, unknown> }).where;
}

describe("loadTournamentsPage — admin-tier scope", () => {
  test("SUPER_ADMIN sees all tournaments (superset of ADMIN)", async () => {
    expect(await whereFor("SUPER_ADMIN")).toEqual({});
  });

  test("ADMIN sees all tournaments", async () => {
    expect(await whereFor("ADMIN")).toEqual({});
  });

  test("ARBITER sees own + collaborations", async () => {
    expect(await whereFor("ARBITER")).toEqual({
      OR: [{ createdById: "u1" }, { collaborators: { some: { userId: "u1" } } }],
    });
  });
});
