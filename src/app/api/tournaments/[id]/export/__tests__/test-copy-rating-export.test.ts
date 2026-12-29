import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Rating submissions of a test copy (docs/plans/arbiter-flexibility.md,
 * Phase 6). A test copy keeps the players' FIDE ids / PKZ and holds random
 * results: its DWZ file (uploaded to the DSB) and its FIDE rating report
 * (RTG) answer the explained block TEST_COPY_RATING_EXPORT (class ii, never
 * overridable) with the way back to the original. Real tournaments export
 * unchanged.
 */

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentReadAccess: vi.fn(async () => ({ tournament: { id: "t1" } })),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const buildDwzExport = vi.fn((..._args: unknown[]) => "<xml/>");
vi.mock("@/lib/export/dwz-export", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/dwz-export")>();
  return { ...actual, buildDwzExport: (...a: unknown[]) => buildDwzExport(...a) };
});
const buildFideRatingReportWorkbook = vi.fn(async () => ({
  xlsx: { writeBuffer: async () => Buffer.from("XLSX") },
}));
vi.mock("@/lib/export/excel", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/excel")>();
  return { ...actual, buildFideRatingReportWorkbook: () => buildFideRatingReportWorkbook() };
});

const tournamentFindUnique = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
  },
}));

import { GET as dwzGET } from "@/app/api/tournaments/[id]/export/dwz/route";
import { GET as rtgGET } from "@/app/api/tournaments/[id]/export/rating-report/route";

const params = Promise.resolve({ id: "t1" });

const base = {
  id: "t1",
  name: "Open (Test)",
  type: "SWISS",
  location: "Hall",
  federation: "GER",
  chiefArbiter: null,
  organizer: null,
  website: null,
  remarks: null,
  ageGroups: null,
  dateFrom: new Date("2026-05-01"),
  dateTo: new Date("2026-05-03"),
  timeControl: "90+30",
  timeControlType: "STANDARD",
  rounds: 5,
  players: [],
  roundsList: [],
};

beforeEach(() => vi.clearAllMocks());

describe.each([
  ["DWZ export", dwzGET, "https://x/api/tournaments/t1/export/dwz"],
  ["FIDE rating report", rtgGET, "https://x/api/tournaments/t1/export/rating-report"],
])("%s of a test copy", (_name, GET, url) => {
  test("answers 409 TEST_COPY_RATING_EXPORT with the way back to the original", async () => {
    tournamentFindUnique.mockResolvedValue({ ...base, isTestCopy: true, testCopyOfId: "orig-1" });
    const res = await GET(new Request(url), { params });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("TEST_COPY_RATING_EXPORT");
    expect(body.error).toBe("tournamentApi.testCopyRatingExport");
    expect(body.block.overridable).toBe(false);
    expect(body.block.workarounds.map((w: { id: string }) => w.id)).toEqual(["openOriginal"]);
    expect(buildDwzExport).not.toHaveBeenCalled();
    expect(buildFideRatingReportWorkbook).not.toHaveBeenCalled();
  });

  test("selects the flag and the original", async () => {
    tournamentFindUnique.mockResolvedValue(null);
    await GET(new Request(url), { params });
    expect(tournamentFindUnique.mock.calls[0][0].select).toMatchObject({
      isTestCopy: true,
      testCopyOfId: true,
    });
  });

  test("a real tournament still exports", async () => {
    tournamentFindUnique.mockResolvedValue({ ...base, isTestCopy: false, testCopyOfId: null });
    const res = await GET(new Request(url), { params });
    expect(res.status).toBe(200);
  });
});
