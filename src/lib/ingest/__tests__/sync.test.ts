import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
  },
}));
vi.mock("@/lib/ingest/registry", () => ({ getConnector: vi.fn() }));
vi.mock("@/lib/ingest/persist", () => ({
  persistTrfImportInput: vi.fn(),
  refreshTrfImportInput: vi.fn(),
}));

import { db } from "@/lib/db";
import { getConnector } from "@/lib/ingest/registry";
import { persistTrfImportInput, refreshTrfImportInput } from "@/lib/ingest/persist";
import { IngestNormalizeError } from "@/lib/ingest/errors";
import { syncSingleTournament } from "../sync";

const mockFindUnique = vi.mocked(db.tournament.findUnique);
const mockGetConnector = vi.mocked(getConnector);
const mockPersist = vi.mocked(persistTrfImportInput);
const mockRefresh = vi.mocked(refreshTrfImportInput);

const trfInput = { tournament: {}, players: [], rounds: [], warnings: [], inferredStatus: "COMPLETED" };

function fakeConnector(overrides: Record<string, unknown> = {}) {
  return {
    source: "TRF_URL" as const,
    canEnumerate: false,
    fetch: vi.fn().mockResolvedValue({ bytes: "trf", contentHash: "hashNEW", sourceRevision: null }),
    normalize: vi.fn().mockReturnValue({ kind: "trf-input", input: trfInput }),
    ...overrides,
  };
}

const baseParams = {
  source: "TRF_URL" as const,
  externalRef: "https://x/t.trf",
  ownerUserId: "bot",
  visibility: "DRAFT" as const,
  normalizeOptions: {},
};

beforeEach(() => {
  vi.clearAllMocks();
  mockPersist.mockResolvedValue({ id: "t1", publicSlug: "s", warnings: [] });
  mockRefresh.mockResolvedValue({ id: "t1", publicSlug: "s", warnings: [] });
});

describe("syncSingleTournament", () => {
  test("creates when the tournament is not yet ingested", async () => {
    mockGetConnector.mockReturnValue(fakeConnector());
    mockFindUnique.mockResolvedValue(null);

    const r = await syncSingleTournament(baseParams);
    expect(r.action).toBe("created");
    expect(r.tournamentId).toBe("t1");
    expect(mockPersist).toHaveBeenCalledOnce();
    // Provenance + visibility flow into the sink.
    expect(mockPersist.mock.calls[0][1]).toMatchObject({
      createdById: "bot",
      visibility: "DRAFT",
      externalSource: "TRF_URL",
      externalRef: "https://x/t.trf",
      sourceContentHash: "hashNEW",
    });
  });

  test("skips (no-op) when the content hash is unchanged", async () => {
    mockGetConnector.mockReturnValue(fakeConnector());
    mockFindUnique.mockResolvedValue({
      id: "t1",
      sourceContentHash: "hashNEW",
      updatedAt: new Date("2026-01-02"),
      lastSyncedAt: new Date("2026-01-02"),
    } as never);

    const r = await syncSingleTournament(baseParams);
    expect(r.action).toBe("skipped");
    expect(mockPersist).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  test("refreshes when content changed and the row was not locally edited", async () => {
    mockGetConnector.mockReturnValue(fakeConnector());
    mockFindUnique.mockResolvedValue({
      id: "t1",
      sourceContentHash: "hashOLD",
      updatedAt: new Date("2026-01-02T00:00:00Z"),
      lastSyncedAt: new Date("2026-01-02T00:00:00Z"), // equal → not edited
    } as never);

    const r = await syncSingleTournament(baseParams);
    expect(r.action).toBe("refreshed");
    expect(mockRefresh).toHaveBeenCalledWith("t1", expect.anything(), {
      sourceContentHash: "hashNEW",
    });
    expect(mockPersist).not.toHaveBeenCalled();
  });

  test("does NOT overwrite when the row was locally edited since last sync", async () => {
    mockGetConnector.mockReturnValue(fakeConnector());
    mockFindUnique.mockResolvedValue({
      id: "t1",
      sourceContentHash: "hashOLD",
      updatedAt: new Date("2026-02-01T00:00:00Z"), // after lastSyncedAt → edited
      lastSyncedAt: new Date("2026-01-02T00:00:00Z"),
    } as never);

    const r = await syncSingleTournament(baseParams);
    expect(r.action).toBe("conflict");
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(mockPersist).not.toHaveBeenCalled();
  });

  test("returns an error result when fetch fails (batch keeps going)", async () => {
    mockGetConnector.mockReturnValue(
      fakeConnector({ fetch: vi.fn().mockRejectedValue(new Error("HTTP 500")) }),
    );
    const r = await syncSingleTournament(baseParams);
    expect(r.action).toBe("error");
    expect(r.message).toContain("HTTP 500");
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  test("returns an error result when normalize rejects the structure", async () => {
    mockGetConnector.mockReturnValue(
      fakeConnector({
        normalize: vi.fn().mockImplementation(() => {
          throw new IngestNormalizeError("UNSUPPORTED_STRUCTURE", "team", "TEAM_TOURNAMENT");
        }),
      }),
    );
    mockFindUnique.mockResolvedValue(null);

    const r = await syncSingleTournament(baseParams);
    expect(r.action).toBe("error");
    expect(r.message).toContain("UNSUPPORTED_STRUCTURE");
    expect(mockPersist).not.toHaveBeenCalled();
  });

  test("errors when no connector is registered for the source", async () => {
    mockGetConnector.mockReturnValue(undefined);
    const r = await syncSingleTournament({ ...baseParams, source: "CHESS_RESULTS" });
    expect(r.action).toBe("error");
    expect(r.message).toContain("no connector");
  });
});
