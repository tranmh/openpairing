import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    ratingList: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

vi.mock("../bulk-insert", () => ({
  bulkInsertRatingEntries: vi.fn().mockResolvedValue(undefined),
}));

import { db } from "@/lib/db";
import { bulkInsertRatingEntries } from "../bulk-insert";
import { syncDwzViaRest, buildDwzDownloadPath } from "../dwz-rest-sync";
import { buildPortalZip, SAMPLE_PORTAL_ZIP } from "./helpers/wertungsportal-zip";
import type { BulkRatingEntry } from "../bulk-insert";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockFindFirst = db.ratingList.findFirst as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockCreate = db.ratingList.create as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockUpdate = db.ratingList.update as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockDelete = db.ratingList.delete as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockDeleteMany = db.ratingList.deleteMany as any;
const mockBulkInsert = vi.mocked(bulkInsertRatingEntries);

const REST_ENV = {
  DWZ_API_BASE_URL: "https://wp.example.de/rs",
};
const OPTIONAL_ENV = ["DWZ_API_DOWNLOAD_FILENAME"];

function fakeClient(zip: Buffer) {
  return { downloadZip: vi.fn().mockResolvedValue(zip) };
}

function insertedRows(): BulkRatingEntry[] {
  return mockBulkInsert.mock.calls.flatMap((c) => c[0] as BulkRatingEntry[]);
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const [k, v] of Object.entries(REST_ENV)) process.env[k] = v;
  for (const k of OPTIONAL_ENV) delete process.env[k];
  mockFindFirst.mockResolvedValue(null);
  mockCreate.mockResolvedValue({ id: "rl-1", type: "DWZ" });
  mockUpdate.mockResolvedValue({});
  mockDeleteMany.mockResolvedValue({ count: 0 });
  mockDelete.mockResolvedValue({});
});

describe("buildDwzDownloadPath", () => {
  it("pins charset and delimiter to the values the parser assumes", () => {
    expect(buildDwzDownloadPath("LV-0-dwzliste.zip")).toBe(
      "/dwz/dwzliste/download/LV-0-dwzliste.zip?charset=windows-1252&delimiter=%2C",
    );
  });
});

describe("syncDwzViaRest", () => {
  it("downloads the default full-list export and runs the shared pipeline", async () => {
    const client = fakeClient(await buildPortalZip(SAMPLE_PORTAL_ZIP));

    const result = await syncDwzViaRest(() => {}, false, { client });

    // Default file name → full federation-wide list ("0" at index 3).
    expect(client.downloadZip).toHaveBeenCalledWith(
      "/dwz/dwzliste/download/LV-0-dwzliste.zip?charset=windows-1252&delimiter=%2C",
    );

    // Validity period = max WocheLetztesRatingturnier across all rows.
    expect(result).toEqual({
      playerCount: 3,
      validityPeriod: "202519",
      skipped: false,
    });
    expect(mockCreate).toHaveBeenCalledWith({
      data: {
        type: "DWZ",
        validityPeriod: "202519",
        contentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
        playerCount: 0,
      },
    });

    const rows = insertedRows();
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.ratingListId === "rl-1")).toBe(true);

    // Full field mapping including the FIDE title/federation the JSON
    // /persons endpoint does not carry, and the windows-1252 umlaut.
    const hans = rows.find((r) => r.name === "Müller,Hans")!;
    expect(hans).toMatchObject({
      rating: 2100,
      dwzIndex: 25,
      title: "FM",
      fideId: "4600001",
      federation: "GER",
      nationalId: "C0327-014",
      pkz: "10103923",
      birthDate: "1990",
      sex: "M",
      club: "SC Berlin", // joined from vereine.csv by ZPS
    });
    const petra = rows.find((r) => r.name === "Schmidt,Petra")!;
    expect(petra).toMatchObject({ sex: "F", rating: 1850, fideId: null });
    const jan = rows.find((r) => r.name === "Novak,Jan")!;
    expect(jan).toMatchObject({ club: "SK Hamburg", rating: 1600 });

    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "rl-1" },
      data: { playerCount: 3 },
    });
    expect(mockDeleteMany).toHaveBeenCalledWith({
      where: { type: "DWZ", id: { not: "rl-1" } },
    });
  });

  it("honours DWZ_API_DOWNLOAD_FILENAME for a Landesverband-filtered list", async () => {
    process.env.DWZ_API_DOWNLOAD_FILENAME = "LV-C-dwzliste.zip";
    const client = fakeClient(await buildPortalZip(SAMPLE_PORTAL_ZIP));

    await syncDwzViaRest(() => {}, false, { client });

    expect(client.downloadZip).toHaveBeenCalledWith(
      expect.stringContaining("/dwz/dwzliste/download/LV-C-dwzliste.zip?"),
    );
  });

  it("skips when the period is already fully imported (no DB writes)", async () => {
    mockFindFirst.mockResolvedValue({
      id: "existing",
      type: "DWZ",
      validityPeriod: "202519",
      playerCount: 95000,
    });
    const client = fakeClient(await buildPortalZip(SAMPLE_PORTAL_ZIP));

    const result = await syncDwzViaRest(() => {}, false, { client });

    expect(result).toEqual({
      playerCount: 95000,
      validityPeriod: "202519",
      skipped: true,
    });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockBulkInsert).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  it("force=true re-imports the same period into the existing row", async () => {
    mockFindFirst.mockResolvedValue({
      id: "existing",
      type: "DWZ",
      validityPeriod: "202519",
      playerCount: 95000,
    });
    const client = fakeClient(await buildPortalZip(SAMPLE_PORTAL_ZIP));

    const result = await syncDwzViaRest(() => {}, true, { client });

    expect(result.skipped).toBe(false);
    expect(result.playerCount).toBe(3);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "existing" },
      data: { playerCount: 3 },
    });
  });

  it("resumes a prior partial import (playerCount=0) into the same row", async () => {
    mockFindFirst.mockResolvedValue({
      id: "stale",
      type: "DWZ",
      validityPeriod: "202519",
      playerCount: 0,
    });
    const client = fakeClient(await buildPortalZip(SAMPLE_PORTAL_ZIP));

    const result = await syncDwzViaRest(() => {}, false, { client });

    expect(result.skipped).toBe(false);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(insertedRows().every((r) => r.ratingListId === "stale")).toBe(true);
  });

  it("refuses an empty export but keeps the row — the content hash is its resume key", async () => {
    // Header-only spieler.csv → no validity period, 0 entries. The content
    // hash still identifies the row, so it stays as the resume sentinel (a
    // later changed-content import's delete-old swap cleans it up).
    const client = fakeClient(await buildPortalZip({ spielerRows: [] }));

    await expect(syncDwzViaRest(() => {}, false, { client })).rejects.toThrow(
      /0 entries/,
    );
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  it("keeps the resume sentinel when an insert fails mid-import", async () => {
    // With a validity period the playerCount=0 row is the documented resume
    // sentinel (same semantics as the CSV path) — it must NOT be deleted.
    mockBulkInsert.mockRejectedValueOnce(new Error("DB write error"));
    const client = fakeClient(await buildPortalZip(SAMPLE_PORTAL_ZIP));

    await expect(syncDwzViaRest(() => {}, false, { client })).rejects.toThrow(
      /DB write error/,
    );
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDeleteMany).not.toHaveBeenCalled();
  });

  it("works with no env at all (defaults to the live portal's full list)", async () => {
    // REST is the only source since the CSV shutdown — zero-config must work.
    for (const k of Object.keys(REST_ENV)) delete process.env[k];
    const client = fakeClient(await buildPortalZip(SAMPLE_PORTAL_ZIP));

    const result = await syncDwzViaRest(() => {}, false, { client });

    expect(result.skipped).toBe(false);
    expect(client.downloadZip).toHaveBeenCalledWith(
      expect.stringContaining("/dwz/dwzliste/download/LV-0-dwzliste.zip"),
    );
  });

  it("propagates download failures without touching the DB", async () => {
    const client = {
      downloadZip: vi.fn().mockRejectedValue(new Error("HTTP 503")),
    };

    await expect(syncDwzViaRest(() => {}, false, { client })).rejects.toThrow(
      /HTTP 503/,
    );
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockBulkInsert).not.toHaveBeenCalled();
  });
});
