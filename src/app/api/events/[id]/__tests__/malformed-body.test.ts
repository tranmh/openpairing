import { describe, test, expect, vi, beforeEach } from "vitest";

// BUG-025 (PUT half): same malformed-JSON-to-500 defect as the sibling POST
// /api/events route — see events/__tests__/malformed-body.test.ts.

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireEventAccess: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    event: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { requireEventAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { PUT } from "../route";

const mockAccess = vi.mocked(requireEventAccess);
const mockUpdate = vi.mocked(db.event.update);
const mockFindUnique = vi.mocked(db.event.findUnique);

beforeEach(() => {
  vi.clearAllMocks();
  mockAccess.mockResolvedValue({
    session: { user: { id: "u1", role: "ARBITER" } } as never,
    event: { id: "e1", createdById: "u1" } as never,
    permission: "OWNER",
  });
  mockFindUnique.mockResolvedValue(null as never);
});

function malformedRequest(): Request {
  return new Request("http://localhost/api/events/e1", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: "{not-json",
  });
}

describe("PUT /api/events/[id] — malformed JSON body (BUG-025)", () => {
  test("returns 400 (not 500) and does not update the event", async () => {
    const res = await PUT(malformedRequest(), { params: Promise.resolve({ id: "e1" }) });
    expect(res!.status).toBe(400);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
