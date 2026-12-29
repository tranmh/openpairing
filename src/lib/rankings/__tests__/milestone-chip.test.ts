import { describe, test, expect, vi, beforeEach } from "vitest";
import { MIN_COHORT_SIZE } from "../percentile";

vi.mock("@/lib/db", () => ({
  db: {
    rankingEntry: {
      findUnique: vi.fn(),
    },
    milestoneCrossing: {
      findMany: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { loadMilestoneChip } from "../profile-chips";

const mockFindUnique = vi.mocked(db.rankingEntry.findUnique);
const mockCrossings = vi.mocked(db.milestoneCrossing.findMany);

function person(overrides: Record<string, unknown> = {}) {
  return {
    id: "1",
    personKey: "pkz:P1",
    name: "Test,Player",
    title: null,
    fideId: null,
    pkz: "P1",
    dwz: 1900,
    dwzIndex: 10,
    fideStd: null,
    fideRapid: null,
    fideBlitz: null,
    birthYear: 2012,
    sex: "M",
    active: true,
    ...overrides,
  } as never;
}

/** A cohort of `n` ages, all older than 8, so an 8-year-old beats everyone. */
function cohort(n: number): { ageAtCrossing: number }[] {
  return Array.from({ length: n }, (_, i) => ({ ageAtCrossing: 12 + i * 0.1 }));
}

beforeEach(() => {
  // resetAllMocks (not clearAllMocks) so a persistent/queued implementation
  // from one test can never bleed into the next.
  vi.resetAllMocks();
});

describe("loadMilestoneChip", () => {
  test("uncensored crossing with a big-enough cohort → pace percentile + deep link", async () => {
    mockFindUnique.mockResolvedValueOnce(person());
    mockCrossings
      // subject crossings (threshold-desc)
      .mockResolvedValueOnce([
        { threshold: 1600, ageAtCrossing: 8, censored: false },
      ] as never)
      // pace cohort (uncensored ages of type/threshold)
      .mockResolvedValueOnce(cohort(MIN_COHORT_SIZE) as never);

    const chip = await loadMilestoneChip({ pkz: "P1", fideId: null });

    expect(chip).toEqual({
      threshold: 1600,
      age: 8,
      censored: false,
      pace: 100, // younger than all 30 → faster than 100 %
      href: "/public/players/milestones?threshold=1600",
    });
  });

  test("uncensored but cohort < MIN_COHORT_SIZE → pace null (chip still shown)", async () => {
    mockFindUnique.mockResolvedValueOnce(person());
    mockCrossings
      .mockResolvedValueOnce([
        { threshold: 1800, ageAtCrossing: 10.5, censored: false },
      ] as never)
      .mockResolvedValueOnce(cohort(MIN_COHORT_SIZE - 1) as never);

    const chip = await loadMilestoneChip({ pkz: "P1", fideId: null });
    expect(chip).toMatchObject({ threshold: 1800, age: 10.5, censored: false, pace: null });
  });

  test("prefers the highest UNCENSORED crossing over a higher censored one", async () => {
    mockFindUnique.mockResolvedValueOnce(person());
    mockCrossings
      // 1800 is higher but censored; 1600 is the highest observed crossing.
      .mockResolvedValueOnce([
        { threshold: 1800, ageAtCrossing: 9, censored: true },
        { threshold: 1600, ageAtCrossing: 8, censored: false },
      ] as never)
      .mockResolvedValueOnce(cohort(MIN_COHORT_SIZE) as never);

    const chip = await loadMilestoneChip({ pkz: "P1", fideId: null });
    expect(chip).toMatchObject({ threshold: 1600, censored: false });
  });

  test("only censored crossings → '≤' variant, no pace, no cohort query", async () => {
    mockFindUnique.mockResolvedValueOnce(person());
    mockCrossings.mockResolvedValueOnce([
      { threshold: 1600, ageAtCrossing: 11.2, censored: true },
      { threshold: 1400, ageAtCrossing: 9.8, censored: true },
    ] as never);

    const chip = await loadMilestoneChip({ pkz: "P1", fideId: null });
    expect(chip).toMatchObject({ threshold: 1600, age: 11.2, censored: true, pace: null });
    // Highest censored chosen; no pace cohort query issued.
    expect(mockCrossings).toHaveBeenCalledTimes(1);
  });

  test("inactive persons still get a chip (a record does not lapse)", async () => {
    mockFindUnique.mockResolvedValueOnce(person({ active: false }));
    mockCrossings
      .mockResolvedValueOnce([
        { threshold: 1600, ageAtCrossing: 8, censored: false },
      ] as never)
      .mockResolvedValueOnce(cohort(MIN_COHORT_SIZE) as never);

    const chip = await loadMilestoneChip({ pkz: "P1", fideId: null });
    expect(chip).not.toBeNull();
  });

  test("no crossings for the subject → null", async () => {
    mockFindUnique.mockResolvedValueOnce(person());
    mockCrossings.mockResolvedValueOnce([] as never);
    expect(await loadMilestoneChip({ pkz: "P1", fideId: null })).toBeNull();
  });

  test("null when the person is not in the directory", async () => {
    mockFindUnique.mockResolvedValue(null);
    expect(await loadMilestoneChip({ pkz: "P9", fideId: null })).toBeNull();
    expect(mockCrossings).not.toHaveBeenCalled();
  });

  test("null when the primary-type subjectKey is missing (found via fideId, DWZ-primary, no pkz)", async () => {
    // Person is found via the fideId key but their PRIMARY type is DWZ (they
    // have a DWZ), and the DWZ subjectKey (pkz) is null → no crossing lookup.
    mockFindUnique.mockResolvedValueOnce(
      person({ dwz: 1900, pkz: null, fideId: "F9", personKey: "fide:F9" }),
    );
    expect(await loadMilestoneChip({ pkz: null, fideId: "F9" })).toBeNull();
    expect(mockCrossings).not.toHaveBeenCalled();
  });

  test("FIDE-primary person keys the crossing lookup by fideId", async () => {
    mockFindUnique.mockResolvedValueOnce(
      person({ dwz: null, dwzIndex: null, fideStd: 2000, fideId: "F9", pkz: null, personKey: "fide:F9" }),
    );
    mockCrossings
      .mockResolvedValueOnce([
        { threshold: 2000, ageAtCrossing: 14, censored: false },
      ] as never)
      .mockResolvedValueOnce(cohort(MIN_COHORT_SIZE) as never);

    const chip = await loadMilestoneChip({ pkz: null, fideId: "F9" });
    expect(chip).toMatchObject({ threshold: 2000, href: "/public/players/milestones?type=FIDE_STANDARD&threshold=2000" });
    // The subject-crossings query used the fideId as subjectKey.
    expect(mockCrossings.mock.calls[0][0]).toMatchObject({
      where: { type: "FIDE_STANDARD", subjectKey: "F9" },
    });
  });
});
