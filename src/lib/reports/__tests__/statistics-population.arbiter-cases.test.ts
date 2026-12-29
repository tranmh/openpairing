/**
 * Decision record D5/9: every figure of the statistics (and IT3) report
 * counts the same players — everybody on the list, withdrawn players
 * included — and the sex is read in the spellings arbiters and files use.
 */
import { describe, expect, it } from "vitest";
import { buildStatistics, sexOf, type StatisticsPlayer } from "../statistics";

const sp = (over: Partial<StatisticsPlayer> = {}): StatisticsPlayer => ({
  title: null,
  ratingInternational: 0,
  ratingNational: 0,
  federation: null,
  sex: null,
  active: true,
  ...over,
});

describe("sexOf", () => {
  it.each([
    ["m", "male"],
    ["M", "male"],
    [" m ", "male"],
    ["male", "male"],
    ["Male", "male"],
    ["männlich", "male"],
    ["MÄNNLICH", "male"],
    ["maennlich", "male"],
    ["w", "female"],
    ["W", "female"],
    ["f", "female"],
    ["F", "female"],
    ["female", "female"],
    ["weiblich", "female"],
    ["Weiblich", "female"],
  ])("%j → %s", (value, expected) => {
    expect(sexOf(value)).toBe(expected);
  });

  it.each([[null], [undefined], [""], ["  "], ["d"], ["x"], ["divers"], ["mw"], ["?"]])("%j → none", (value) => {
    expect(sexOf(value)).toBeNull();
  });
});

describe("one population for every figure", () => {
  const withdrawnGm = sp({
    title: "GM",
    ratingInternational: 2600,
    ratingNational: 2650,
    federation: "NED",
    sex: "M",
    active: false,
  });
  const active = sp({ ratingInternational: 2000, ratingNational: 1900, federation: "GER", sex: "w" });

  it("a withdrawn titled player counts in titled, FIDE, national, federation and sex", () => {
    const s = buildStatistics([withdrawnGm, active]);
    expect(s.playerCounts).toEqual({
      total: 2,
      active: 1,
      titled: 1,
      ratedFide: 2,
      ratedNational: 2,
      unrated: 0,
      male: 1,
      female: 1,
    });
    expect(s.ratingStats.national).toEqual({ min: 1900, max: 2650, average: 2275, median: 2275 });
    expect(s.federationBreakdown.map((f) => f.federation).sort()).toEqual(["GER", "NED"]);
  });

  it("titled + untitled = total; male + female + unknown = total", () => {
    const players = [withdrawnGm, active, sp({ sex: "x" }), sp({ title: "IM", sex: "f", active: false })];
    const s = buildStatistics(players);
    expect(s.playerCounts.titled).toBe(2);
    const untitled = s.titleDistribution.find((t) => t.title === "Untitled")?.count ?? 0;
    expect(s.playerCounts.titled + untitled).toBe(s.playerCounts.total);
    expect(s.playerCounts.male + s.playerCounts.female + 1).toBe(s.playerCounts.total);
  });

  it("rated national + unrated never exceeds total, withdrawn or not", () => {
    const s = buildStatistics([sp({ ratingNational: 1500, active: false }), sp({ active: false }), sp()]);
    expect(s.playerCounts.ratedNational).toBe(1);
    expect(s.playerCounts.unrated).toBe(2);
    expect(s.playerCounts.active).toBe(1);
  });

  it("an empty field gives zeros and no figures", () => {
    const s = buildStatistics([]);
    expect(s.playerCounts.total).toBe(0);
    expect(s.ratingStats).toEqual({ fide: null, national: null });
  });
});
