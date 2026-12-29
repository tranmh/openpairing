import { describe, it, expect, vi, beforeEach } from "vitest";

const mockRequireAdmin = vi.fn();
const mockBackfill = vi.fn();
const mockJobCreate = vi.fn();
const mockJobUpdate = vi.fn();

vi.mock("@/lib/auth-helpers", () => ({
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));
vi.mock("@/lib/db", () => ({
  db: {
    jobRun: {
      create: (...a: unknown[]) => mockJobCreate(...a),
      update: (...a: unknown[]) => mockJobUpdate(...a),
    },
  },
}));
vi.mock("@/lib/rankings/backfill-percentile-snapshots", () => ({
  backfillPercentileSnapshots: (...a: unknown[]) => mockBackfill(...a),
}));
vi.mock("@/lib/rating-lists/sync-lock", () => ({
  withRatingListSyncLock: (
    _label: string,
    _log: (line: string) => void,
    fn: () => Promise<unknown>,
  ) => fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

import { POST } from "../route";

function post(body?: string): Request {
  return new Request("http://localhost/api/admin/percentiles/backfill", {
    method: "POST",
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAdmin.mockResolvedValue({ user: { id: "admin1" } });
  mockJobCreate.mockResolvedValue({ id: "job1" });
  mockJobUpdate.mockResolvedValue({});
  mockBackfill.mockResolvedValue({
    monthsEvaluated: 1,
    monthsSkipped: 0,
    inserted: 5,
  });
});

describe("POST /api/admin/percentiles/backfill", () => {
  it("runs with default options when no body is sent", async () => {
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(mockBackfill).toHaveBeenCalledTimes(1);
    const opts = mockBackfill.mock.calls[0]![1] as Record<string, unknown>;
    expect(opts.recompute).toBeUndefined();
    expect(opts.until).toBeUndefined();
  });

  it("passes recompute and until through to the backfill", async () => {
    const res = await POST(
      post(JSON.stringify({ recompute: true, until: "2018-01-01T00:00:00Z" })),
    );
    expect(res.status).toBe(200);
    const opts = mockBackfill.mock.calls[0]![1] as {
      recompute?: boolean;
      until?: Date;
    };
    expect(opts.recompute).toBe(true);
    expect(opts.until).toBeInstanceOf(Date);
    expect(opts.until!.toISOString()).toBe("2018-01-01T00:00:00.000Z");
  });

  it("rejects a non-boolean recompute with 400 { error, details }", async () => {
    const res = await POST(post(JSON.stringify({ recompute: "yes" })));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details?: unknown };
    expect(body.error).toBe("validationFailed");
    expect(body.details).toBeDefined();
    expect(mockBackfill).not.toHaveBeenCalled();
    expect(mockJobCreate).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await POST(post("{not json"));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("invalidJson");
    expect(mockBackfill).not.toHaveBeenCalled();
  });
});
