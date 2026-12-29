import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    ratingHistorySnapshot: {
      findMany: vi.fn(),
    },
    // The consent post-filter's single OPT_OUT lookup.
    playerProfile: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import {
  computeMoverDelta,
  loadMoverChip,
  moverChipCandidates,
  pickMoverChip,
  MOVER_CHIP_MAX_ROWS,
  MOVER_CHIP_MIN_DELTA,
  MOVER_CHIP_WINDOW_DAYS,
} from "../mover-chip";

const mockFindMany = vi.mocked(db.ratingHistorySnapshot.findMany);
const mockOptOut = vi.mocked(db.playerProfile.findMany);

const NOW = new Date("2026-07-27T12:00:00Z");
/** 30 days before NOW. */
const WINDOW_START = new Date("2026-06-27T12:00:00Z");

function snap(iso: string, rating: number) {
  return { rating, observedAt: new Date(iso) };
}

beforeEach(() => {
  vi.resetAllMocks();
  // Default: nobody opted out.
  mockOptOut.mockResolvedValue([] as never);
});

describe("computeMoverDelta", () => {
  test("pre-window baseline vs. latest in-window snapshot", () => {
    expect(
      computeMoverDelta(
        [
          snap("2026-05-01T00:00:00Z", 1413),
          snap("2026-07-06T00:00:00Z", 1460),
          snap("2026-07-20T00:00:00Z", 1500),
        ],
        WINDOW_START,
      ),
    ).toEqual({ currentRating: 1500, previousRating: 1413, delta: 87 });
  });

  test("input order does not matter", () => {
    expect(
      computeMoverDelta(
        [
          snap("2026-07-20T00:00:00Z", 1500),
          snap("2026-05-01T00:00:00Z", 1413),
        ],
        WINDOW_START,
      ),
    ).toMatchObject({ delta: 87 });
  });

  test("no snapshot inside the window → null (the rating did not move)", () => {
    expect(
      computeMoverDelta(
        [snap("2026-01-01T00:00:00Z", 1400), snap("2026-05-01T00:00:00Z", 1450)],
        WINDOW_START,
      ),
    ).toBeNull();
  });

  test("history starts inside the window: earliest in-window is the baseline (>= 2 rows)", () => {
    expect(
      computeMoverDelta(
        [snap("2026-06-29T00:00:00Z", 1200), snap("2026-07-20T00:00:00Z", 1275)],
        WINDOW_START,
      ),
    ).toEqual({ currentRating: 1275, previousRating: 1200, delta: 75 });
  });

  test("a single first-ever snapshot inside the window → null (not a gain)", () => {
    expect(
      computeMoverDelta([snap("2026-07-20T00:00:00Z", 1275)], WINDOW_START),
    ).toBeNull();
  });

  test("a snapshot exactly at the window start counts as inside the window", () => {
    expect(
      computeMoverDelta(
        [snap(WINDOW_START.toISOString(), 1300), snap("2026-07-20T00:00:00Z", 1340)],
        WINDOW_START,
      ),
    ).toMatchObject({ previousRating: 1300, delta: 40 });
  });

  test("zero endpoints are rejected (0 = no rating in that list)", () => {
    expect(
      computeMoverDelta(
        [snap("2026-05-01T00:00:00Z", 0), snap("2026-07-20T00:00:00Z", 1450)],
        WINDOW_START,
      ),
    ).toBeNull();
    expect(
      computeMoverDelta(
        [snap("2026-05-01T00:00:00Z", 1450), snap("2026-07-20T00:00:00Z", 0)],
        WINDOW_START,
      ),
    ).toBeNull();
  });

  test("losses produce a negative delta (the chip filter, not this, hides them)", () => {
    expect(
      computeMoverDelta(
        [snap("2026-05-01T00:00:00Z", 1500), snap("2026-07-20T00:00:00Z", 1400)],
        WINDOW_START,
      ),
    ).toMatchObject({ delta: -100 });
  });

  test("empty series → null", () => {
    expect(computeMoverDelta([], WINDOW_START)).toBeNull();
  });
});

describe("moverChipCandidates", () => {
  test("DWZ first, then FIDE standard; keys are trimmed", () => {
    expect(moverChipCandidates({ pkz: " P1 ", fideId: " 4650891 " })).toEqual([
      { type: "DWZ", subjectKey: "P1" },
      { type: "FIDE_STANDARD", subjectKey: "4650891" },
    ]);
  });

  test("missing keys are skipped", () => {
    expect(moverChipCandidates({ pkz: null, fideId: "F9" })).toEqual([
      { type: "FIDE_STANDARD", subjectKey: "F9" },
    ]);
    expect(moverChipCandidates({ pkz: null, fideId: null })).toEqual([]);
  });
});

describe("pickMoverChip (threshold boundaries, gains only)", () => {
  const delta = (d: number) => ({
    currentRating: 1400 + d,
    previousRating: 1400,
    delta: d,
  });

  test("exactly at the threshold qualifies", () => {
    expect(
      pickMoverChip([{ type: "DWZ", delta: delta(MOVER_CHIP_MIN_DELTA) }]),
    ).toMatchObject({ delta: MOVER_CHIP_MIN_DELTA, windowDays: MOVER_CHIP_WINDOW_DAYS });
  });

  test("one point below the threshold does not", () => {
    expect(
      pickMoverChip([{ type: "DWZ", delta: delta(MOVER_CHIP_MIN_DELTA - 1) }]),
    ).toBeNull();
  });

  test("losses never earn a chip, however large", () => {
    expect(pickMoverChip([{ type: "DWZ", delta: delta(-200) }])).toBeNull();
    expect(
      pickMoverChip([{ type: "DWZ", delta: delta(-MOVER_CHIP_MIN_DELTA) }]),
    ).toBeNull();
  });

  test("null deltas are skipped", () => {
    expect(pickMoverChip([{ type: "DWZ", delta: null }])).toBeNull();
  });

  test("the biggest qualifying gain wins across types", () => {
    expect(
      pickMoverChip([
        { type: "DWZ", delta: delta(40) },
        { type: "FIDE_STANDARD", delta: delta(90) },
      ]),
    ).toMatchObject({ type: "FIDE_STANDARD", delta: 90 });
  });

  test("a tie goes to the earlier candidate (DWZ)", () => {
    expect(
      pickMoverChip([
        { type: "DWZ", delta: delta(50) },
        { type: "FIDE_STANDARD", delta: delta(50) },
      ]),
    ).toMatchObject({ type: "DWZ" });
  });

  test("href: DWZ is the board default, other types carry the type param", () => {
    expect(pickMoverChip([{ type: "DWZ", delta: delta(50) }])?.href).toBe(
      "/public/players/movers",
    );
    expect(
      pickMoverChip([{ type: "FIDE_STANDARD", delta: delta(50) }])?.href,
    ).toBe("/public/players/movers?type=FIDE_STANDARD");
  });

  test("a custom threshold is honoured", () => {
    expect(pickMoverChip([{ type: "DWZ", delta: delta(10) }], 30, 5)).toMatchObject(
      { delta: 10 },
    );
  });
});

describe("loadMoverChip", () => {
  test("queries one bounded window per key and returns the gain chip", async () => {
    mockFindMany.mockResolvedValueOnce([
      snap("2026-07-20T00:00:00Z", 1500),
      snap("2026-05-01T00:00:00Z", 1413),
    ] as never);

    const chip = await loadMoverChip({ pkz: "P1", fideId: null }, NOW);

    expect(chip).toEqual({
      delta: 87,
      windowDays: MOVER_CHIP_WINDOW_DAYS,
      type: "DWZ",
      currentRating: 1500,
      previousRating: 1413,
      href: "/public/players/movers",
    });
    expect(mockFindMany).toHaveBeenCalledTimes(1);
    expect(mockFindMany.mock.calls[0][0]).toMatchObject({
      where: { type: "DWZ", subjectKey: "P1" },
      orderBy: { observedAt: "desc" },
      take: MOVER_CHIP_MAX_ROWS,
    });
  });

  test("no keys → null without touching the DB", async () => {
    expect(await loadMoverChip({ pkz: null, fideId: null }, NOW)).toBeNull();
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("a sub-threshold gain yields no chip", async () => {
    mockFindMany.mockResolvedValueOnce([
      snap("2026-07-20T00:00:00Z", 1430),
      snap("2026-05-01T00:00:00Z", 1413),
    ] as never);
    expect(await loadMoverChip({ pkz: "P1", fideId: null }, NOW)).toBeNull();
  });

  test("a big loss yields no chip (hype, not shame)", async () => {
    mockFindMany.mockResolvedValueOnce([
      snap("2026-07-20T00:00:00Z", 1300),
      snap("2026-05-01T00:00:00Z", 1500),
    ] as never);
    expect(await loadMoverChip({ pkz: "P1", fideId: null }, NOW)).toBeNull();
  });

  test("both keys are evaluated and the bigger gain wins", async () => {
    // DWZ +40, FIDE standard +120 → the FIDE chip.
    mockFindMany
      .mockResolvedValueOnce([
        snap("2026-07-20T00:00:00Z", 1453),
        snap("2026-05-01T00:00:00Z", 1413),
      ] as never)
      .mockResolvedValueOnce([
        snap("2026-07-01T00:00:00Z", 2020),
        snap("2026-04-01T00:00:00Z", 1900),
      ] as never);

    const chip = await loadMoverChip({ pkz: "P1", fideId: "F9" }, NOW);
    expect(chip).toMatchObject({ type: "FIDE_STANDARD", delta: 120 });
    expect(mockFindMany).toHaveBeenCalledTimes(2);
    expect(mockFindMany.mock.calls[1][0]).toMatchObject({
      where: { type: "FIDE_STANDARD", subjectKey: "F9" },
    });
  });

  test("no snapshots at all → null", async () => {
    mockFindMany.mockResolvedValueOnce([] as never);
    expect(await loadMoverChip({ pkz: "P1", fideId: null }, NOW)).toBeNull();
  });

  test("an erased / opted-out player gets no chip (index-agnostic PKZ match)", async () => {
    mockFindMany.mockResolvedValueOnce([
      snap("2026-07-20T00:00:00Z", 1500),
      snap("2026-05-01T00:00:00Z", 1413),
    ] as never);
    mockOptOut.mockResolvedValue([{ profileKey: "dsb-10-029-3" }] as never);

    expect(await loadMoverChip({ pkz: "10-029", fideId: null }, NOW)).toBeNull();
  });

  test("a qualifying gain survives when the OPT_OUT pool holds someone else", async () => {
    mockFindMany.mockResolvedValueOnce([
      snap("2026-07-20T00:00:00Z", 1500),
      snap("2026-05-01T00:00:00Z", 1413),
    ] as never);
    mockOptOut.mockResolvedValue([{ profileKey: "dsb-10-030-1" }] as never);

    expect(await loadMoverChip({ pkz: "10-029", fideId: null }, NOW)).toMatchObject({
      delta: 87,
    });
  });

  test("no consent query when there is no chip to hide", async () => {
    mockFindMany.mockResolvedValueOnce([
      snap("2026-07-20T00:00:00Z", 1430),
      snap("2026-05-01T00:00:00Z", 1413),
    ] as never);
    await loadMoverChip({ pkz: "P1", fideId: null }, NOW);
    expect(mockOptOut).not.toHaveBeenCalled();
  });
});
