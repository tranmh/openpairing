import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { ingestFeed: { update: vi.fn().mockResolvedValue({}) } },
}));
vi.mock("@/lib/ingest/registry", () => ({ getConnector: vi.fn() }));
vi.mock("@/lib/ingest/service-user", () => ({
  resolveFeedOwnerId: vi.fn().mockResolvedValue("bot"),
}));
vi.mock("@/lib/ingest/sync", () => ({ syncSingleTournament: vi.fn() }));

import { db } from "@/lib/db";
import { getConnector } from "@/lib/ingest/registry";
import { syncSingleTournament } from "@/lib/ingest/sync";
import { runFeedHarvest, startOfCurrentYear } from "../harvest";

const mockGetConnector = vi.mocked(getConnector);
const mockSync = vi.mocked(syncSingleTournament);
const mockFeedUpdate = vi.mocked(db.ingestFeed.update);

const NOW = new Date("2026-07-10T12:00:00Z");

function feed(overrides: Record<string, unknown> = {}) {
  return {
    id: "f1",
    source: "LICHESS",
    ref: "team1",
    mode: "ENUMERATE",
    status: "ACTIVE",
    intervalMinutes: 60,
    publishOnIngest: false,
    ownerUserId: null,
    ratedFide: false,
    ratedNational: false,
    lastPolledAt: null,
    lastSyncCursor: null,
    backfillCursor: null,
    backfillUntil: null,
    backfillDone: false,
    lastError: null,
    createdAt: NOW,
    updatedAt: NOW,
    label: null,
    ...overrides,
  } as never;
}

function connectorWithRefs(refs: unknown[]) {
  return { source: "LICHESS", canEnumerate: true, fetch: vi.fn(), normalize: vi.fn(), list: vi.fn().mockResolvedValue({ refs }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSync.mockResolvedValue({ action: "created", externalRef: "x", tournamentId: "t" });
});

describe("startOfCurrentYear", () => {
  test("returns Jan 1 UTC of the given date's year", () => {
    expect(startOfCurrentYear(NOW).toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("runFeedHarvest — backfill", () => {
  test("enumerates from start of year and imports each, advancing the cursor", async () => {
    const connector = connectorWithRefs([
      { source: "LICHESS", externalRef: "s1", startsAt: new Date("2026-02-01T00:00:00Z") },
      { source: "LICHESS", externalRef: "s2", startsAt: new Date("2026-05-01T00:00:00Z") },
    ]);
    mockGetConnector.mockReturnValue(connector as never);

    const summary = await runFeedHarvest(feed(), NOW);

    expect(summary.mode).toBe("backfill");
    expect(summary.listed).toBe(2);
    expect(summary.created).toBe(2);
    // Enumerated from Jan 1 of the current year.
    expect(connector.list).toHaveBeenCalledWith(
      expect.objectContaining({ seed: "team1", since: startOfCurrentYear(NOW) }),
    );
    expect(mockSync).toHaveBeenCalledTimes(2);
    // Watermark advanced to the newest startsAt; backfill marked done.
    const update = mockFeedUpdate.mock.calls[0][0].data;
    expect(update.backfillDone).toBe(true);
    expect(update.lastSyncCursor).toBe("2026-05-01T00:00:00.000Z");
  });
});

describe("runFeedHarvest — incremental", () => {
  test("enumerates only since the stored watermark", async () => {
    const connector = connectorWithRefs([
      { source: "LICHESS", externalRef: "s3", startsAt: new Date("2026-07-01T00:00:00Z") },
    ]);
    mockGetConnector.mockReturnValue(connector as never);

    const summary = await runFeedHarvest(
      feed({ backfillDone: true, lastSyncCursor: "2026-06-01T00:00:00.000Z" }),
      NOW,
    );

    expect(summary.mode).toBe("incremental");
    expect(connector.list).toHaveBeenCalledWith(
      expect.objectContaining({ since: new Date("2026-06-01T00:00:00.000Z") }),
    );
  });
});

describe("runFeedHarvest — guards", () => {
  test("errors when the source cannot enumerate", async () => {
    mockGetConnector.mockReturnValue({ source: "CHESS_RESULTS", canEnumerate: false, fetch: vi.fn(), normalize: vi.fn() } as never);
    const summary = await runFeedHarvest(feed({ source: "CHESS_RESULTS" }), NOW);
    expect(summary.error).toBe(1);
    expect(mockSync).not.toHaveBeenCalled();
  });
});
