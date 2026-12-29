import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    $queryRaw: vi.fn(),
  },
}));

import { db } from "@/lib/db";

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns 200 with status ok when DB is reachable", async () => {
    vi.mocked(db.$queryRaw).mockResolvedValue([{ 1: 1 }]);

    const { GET } = await import("../route");
    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.status).toBe("ok");
  });

  test("returns 503 when DB is unreachable", async () => {
    vi.mocked(db.$queryRaw).mockRejectedValue(new Error("Connection refused"));

    const { GET } = await import("../route");
    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.status).toBe("error");
  });
});
