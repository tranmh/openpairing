import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock the Prisma client the same way the geocode/route tests do: replace
// "@/lib/db" with an object whose model methods are vi.fn()s.
vi.mock("@/lib/db", () => ({
  db: {
    ratingListEntry: {
      findMany: vi.fn(),
    },
    club: {
      findMany: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
    $executeRaw: vi.fn().mockResolvedValue(0),
  },
}));

// Geocoding is wired into refreshClubs() but exercised by its own suite. Stub
// it here so refreshClubs() doesn't re-hit the db mock, and so we can assert it
// runs exactly once at the end of a refresh.
vi.mock("../geocode-clubs", () => ({
  geocodeClubsSafe: vi.fn().mockResolvedValue({ scanned: 0, geocoded: 0 }),
}));

import { db } from "@/lib/db";
import { refreshClubs, refreshClubsForSync } from "../refresh-clubs";
import { geocodeClubsSafe } from "../geocode-clubs";

const entryFindMany = vi.mocked(db.ratingListEntry.findMany);
const clubFindMany = vi.mocked(db.club.findMany);
const clubUpdate = vi.mocked(db.club.update);
const clubCreate = vi.mocked(db.club.create);
const geocode = vi.mocked(geocodeClubsSafe);

beforeEach(() => {
  vi.clearAllMocks();
  // Default: empty rating-list stream (both the club pass and the FIDE-Elo
  // pass terminate on the first empty batch) and no pre-existing clubs.
  entryFindMany.mockResolvedValue([] as never);
  clubFindMany.mockResolvedValue([] as never);
  clubUpdate.mockResolvedValue({} as never);
  clubCreate.mockResolvedValue({} as never);
  geocode.mockResolvedValue({ scanned: 0, geocoded: 0 });
});

describe("refreshClubs geocoding wiring", () => {
  it("returns the new geocodedCount field sourced from geocodeClubsSafe", async () => {
    geocode.mockResolvedValue({ scanned: 12, geocoded: 5 });

    const result = await refreshClubs();

    // Existing counts still computed (empty rating list → all zero/empty).
    expect(result.clubCount).toBe(0);
    expect(result.emptiedCount).toBe(0);
    expect(result.totalMembers).toBe(0);
    // New field surfaces the geocoder's `geocoded` count.
    expect(result.geocodedCount).toBe(5);
  });

  it("invokes geocodeClubsSafe exactly once per refresh", async () => {
    await refreshClubs();
    expect(geocode).toHaveBeenCalledTimes(1);
    expect(geocode).toHaveBeenCalledWith();
  });

  it("resolves normally and reports geocodedCount:0 when nothing is geocoded", async () => {
    // Contract: geocodeClubsSafe never throws (it swallows internally — covered
    // by the geocode-clubs suite), so a refresh resolves normally and carries a
    // zero count straight through.
    geocode.mockResolvedValue({ scanned: 0, geocoded: 0 });

    await expect(refreshClubs()).resolves.toMatchObject({ geocodedCount: 0 });
  });
});

describe("refreshClubsForSync (post-sync wrapper)", () => {
  it("rebuilds the directory and logs a one-line summary on success", async () => {
    const log = vi.fn();

    await refreshClubsForSync(log);

    // It actually ran a refresh (geocode is the tail of refreshClubs()).
    expect(geocode).toHaveBeenCalledTimes(1);
    // Summary line carries the counts so it lands in the JobRun output stream.
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("[Club Refresh] Rebuilding"),
    );
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(
        /\[Club Refresh\] Done: clubs=0 members=0 emptied=0 geocoded=0/,
      ),
    );
  });

  it("never throws when the refresh fails — logs a warning instead", async () => {
    // A club-refresh failure must not fail the rating-list import that
    // triggered it, so the wrapper swallows and warns.
    entryFindMany.mockRejectedValue(new Error("db exploded"));
    const log = vi.fn();

    await expect(refreshClubsForSync(log)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/\[Club Refresh\] WARNING:.*db exploded/),
    );
  });
});
