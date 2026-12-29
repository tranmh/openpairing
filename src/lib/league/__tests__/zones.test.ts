import { describe, expect, it } from "vitest";
import { divisionZones, hasZones } from "../zones";

const rows = (...ranks: number[]) => ranks.map((rank) => ({ rank }));
const zones = (marks: ReturnType<typeof divisionZones>) =>
  marks.map((m) => (m.zone === null ? "-" : `${m.zone === "PROMOTION" ? "P" : "R"}${m.undecided ? "?" : ""}`));

describe("divisionZones", () => {
  it("marks the first promotion and the last relegation places", () => {
    expect(zones(divisionZones(rows(1, 2, 3, 4, 5, 6), { promotionSlots: 1, relegationSlots: 2 }))).toEqual([
      "P", "-", "-", "-", "R", "R",
    ]);
  });

  it("no slots: no zone", () => {
    expect(zones(divisionZones(rows(1, 2, 3), { promotionSlots: null, relegationSlots: 0 }))).toEqual(["-", "-", "-"]);
    expect(hasZones({ promotionSlots: null, relegationSlots: 0 })).toBe(false);
    expect(hasZones({ promotionSlots: 1, relegationSlots: null })).toBe(true);
  });

  it("a shared rank across the promotion border is undecided for every row of it", () => {
    expect(zones(divisionZones(rows(1, 1, 3, 4), { promotionSlots: 1, relegationSlots: 0 }))).toEqual([
      "P?", "P?", "-", "-",
    ]);
  });

  it("a shared rank inside a zone is decided", () => {
    expect(zones(divisionZones(rows(1, 1, 3, 4), { promotionSlots: 2, relegationSlots: 0 }))).toEqual(["P", "P", "-", "-"]);
  });

  it("a shared rank across the relegation border is undecided", () => {
    expect(zones(divisionZones(rows(1, 2, 3, 4, 4), { promotionSlots: 0, relegationSlots: 1 }))).toEqual([
      "-", "-", "-", "R?", "R?",
    ]);
  });

  it("a withdrawn team is relegated wherever it stands, in addition to the relegation places (SVW WTO § 11 (3))", () => {
    const table = [{ rank: 1 }, { rank: 2, withdrawn: true }, { rank: 3 }, { rank: 4 }, { rank: 5 }];
    expect(zones(divisionZones(table, { promotionSlots: 1, relegationSlots: 2 }))).toEqual(["P", "R", "-", "R", "R"]);
  });

  it("a withdrawn team takes no promotion place", () => {
    const table = [{ rank: 1, withdrawn: true }, { rank: 2 }, { rank: 3 }];
    expect(zones(divisionZones(table, { promotionSlots: 1, relegationSlots: 1 }))).toEqual(["R", "P", "R"]);
  });

  it("a withdrawn team is relegated also without relegation places (§ 11 (3): regardless of the places)", () => {
    const table = [{ rank: 1 }, { rank: 2, withdrawn: true }];
    expect(zones(divisionZones(table, { promotionSlots: 1, relegationSlots: 0 }))).toEqual(["P", "R"]);
  });

  it("overlapping slots in a short table: promotion wins", () => {
    expect(zones(divisionZones(rows(1, 2), { promotionSlots: 2, relegationSlots: 2 }))).toEqual(["P", "P"]);
  });

  it("a group reaching both borders is undecided for promotion", () => {
    expect(zones(divisionZones(rows(1, 1, 1), { promotionSlots: 1, relegationSlots: 1 }))).toEqual(["P?", "P?", "P?"]);
  });

  it("play-off places (P14): the place after the promotion places and the place above the relegation places, marked playoff", () => {
    const marks = divisionZones(rows(1, 2, 3, 4, 5, 6), { promotionSlots: 1, relegationSlots: 1, promotionPlayoff: true, relegationPlayoff: true });
    expect(zones(marks)).toEqual(["P", "P", "-", "-", "R", "R"]);
    expect(marks.map((m) => Boolean(m.playoff))).toEqual([false, true, false, false, true, false]);
    expect(hasZones({ promotionSlots: 0, relegationSlots: 0, relegationPlayoff: true })).toBe(true);
  });

  it("a shared rank across a play-off border is undecided", () => {
    const marks = divisionZones(rows(1, 2, 2, 4), { promotionSlots: 1, relegationSlots: 0, promotionPlayoff: true });
    expect(zones(marks)).toEqual(["P", "P?", "P?", "-"]);
  });
});
