import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock the Prisma client the same way the API route tests do: replace
// "@/lib/db" with an object whose `club` model methods are vi.fn()s.
vi.mock("@/lib/db", () => ({
  db: {
    club: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { resolveClubCoord, geocodeClubs, geocodeClubsSafe } from "../geocode-clubs";

const findMany = vi.mocked(db.club.findMany);
const update = vi.mocked(db.club.update);

/** The service selects only these four fields; the mock resolves the narrowed
 *  rows. Cast through `never[]` so we don't have to fabricate the full Club
 *  model shape that Prisma's findMany signature otherwise expects. */
type SelectedClub = { id: string; name: string; city: string | null; state: string | null };
const rows = (clubs: SelectedClub[]) => findMany.mockResolvedValue(clubs as never);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolveClubCoord (pure)", () => {
  it("resolves a plain town directly", () => {
    const coord = resolveClubCoord("SC Göppingen 1949");
    expect(coord).not.toBeNull();
    expect(coord!.city).toBe("Göppingen");
    expect(coord!.lat).toBeCloseTo(48.70354, 4);
    expect(coord!.lng).toBeCloseTo(9.65209, 4);
    expect(coord!.state).toBe("Baden-Württemberg");
  });

  it("uses the Munich exonym alias and overrides the city back to the German town", () => {
    const coord = resolveClubCoord("SK München");
    expect(coord).not.toBeNull();
    // Coords come from the English "Munich" record (the Bavarian city)...
    expect(coord!.lat).toBeCloseTo(48.13743, 4);
    expect(coord!.lng).toBeCloseTo(11.57549, 4);
    expect(coord!.state).toBe("Bayern");
    // ...but the displayed city stays German.
    expect(coord!.city).toBe("München");
  });

  it("uses the Nuremberg exonym alias and overrides the city back to German", () => {
    const coord = resolveClubCoord("SC Nürnberg");
    expect(coord).not.toBeNull();
    expect(coord!.lat).toBeCloseTo(49.45421, 4);
    expect(coord!.lng).toBeCloseTo(11.07752, 4);
    expect(coord!.city).toBe("Nürnberg");
  });

  it("falls back to the last word for multi-word sponsor remainders", () => {
    // extractTown("SV Werder Bremen") => "Werder Bremen"; the direct lookup
    // misses, so the last-word fallback resolves "Bremen".
    const coord = resolveClubCoord("SV Werder Bremen");
    expect(coord).not.toBeNull();
    expect(coord!.city).toBe("Bremen");
    expect(coord!.lat).toBeCloseTo(53.07582, 4);
    expect(coord!.lng).toBeCloseTo(8.80717, 4);
  });

  it("returns null when no town can be extracted", () => {
    expect(resolveClubCoord("SC")).toBeNull();
  });

  it("returns null when the extracted town is unknown to the gazetteer", () => {
    // "Barcelona" extracts as a town but isn't in the German gazetteer.
    expect(resolveClubCoord("FC Barcelona")).toBeNull();
  });
});

describe("geocodeClubs (db mocked)", () => {
  it("queries ONLY clubs missing both coordinates", async () => {
    rows([]);
    await geocodeClubs();
    expect(findMany).toHaveBeenCalledTimes(1);
    const arg = findMany.mock.calls[0]![0] as {
      where: Record<string, unknown>;
      select: Record<string, unknown>;
    };
    // Incremental + non-destructive: the where-clause filters to null coords,
    // so already-geocoded clubs (non-null lat/lng) are never in the query set —
    // a second run after geocoding therefore touches nothing (idempotent).
    expect(arg.where).toEqual({ latitude: null, longitude: null });
    expect(arg.select).toEqual({ id: true, name: true, city: true, state: true });
  });

  it("updates a resolvable club with lat/lng and fills null city/state", async () => {
    rows([
      { id: "c1", name: "SC Göppingen 1949", city: null, state: null },
    ]);
    update.mockResolvedValue({} as never);

    const result = await geocodeClubs();

    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: {
        latitude: expect.closeTo(48.70354, 4),
        longitude: expect.closeTo(9.65209, 4),
        city: "Göppingen",
        state: "Baden-Württemberg",
      },
    });
    expect(result).toEqual({ scanned: 1, geocoded: 1 });
  });

  it("never clobbers an already-set city/state", async () => {
    rows([
      { id: "c2", name: "SC Göppingen 1949", city: "Custom City", state: "Custom State" },
    ]);
    update.mockResolvedValue({} as never);

    await geocodeClubs();

    const data = (update.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(data.city).toBe("Custom City");
    expect(data.state).toBe("Custom State");
    // Coordinates are still set (they were null).
    expect(data.latitude).toBeCloseTo(48.70354, 4);
    expect(data.longitude).toBeCloseTo(9.65209, 4);
  });

  it("does not update a club whose name can't be resolved", async () => {
    rows([
      { id: "c3", name: "FC Barcelona", city: null, state: null },
    ]);

    const result = await geocodeClubs();

    expect(update).not.toHaveBeenCalled();
    expect(result).toEqual({ scanned: 1, geocoded: 0 });
  });

  it("counts scanned vs geocoded across a mixed batch", async () => {
    rows([
      { id: "a", name: "SC Göppingen 1949", city: null, state: null },
      { id: "b", name: "FC Barcelona", city: null, state: null },
      { id: "c", name: "SK München", city: null, state: null },
    ]);
    update.mockResolvedValue({} as never);

    const result = await geocodeClubs();

    expect(result).toEqual({ scanned: 3, geocoded: 2 });
    expect(update).toHaveBeenCalledTimes(2);
  });
});

describe("geocodeClubsSafe", () => {
  it("swallows errors and returns zeroed counts", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    findMany.mockRejectedValue(new Error("db down"));

    const result = await geocodeClubsSafe();

    expect(result).toEqual({ scanned: 0, geocoded: 0 });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
