import { describe, expect, it } from "vitest";
import { leagueDay, leagueParts, leagueWallClockToIso, LEAGUE_TIME_ZONE } from "../league-time";

// Phase 3 review finding 11: league dates are entered and shown as the wall
// clock of the league zone, whatever zone the process (browser) runs in.
describe("league time (Europe/Berlin wall clock)", () => {
  it("is Europe/Berlin", () => {
    expect(LEAGUE_TIME_ZONE).toBe("Europe/Berlin");
  });

  it("winter and summer: the wall clock maps to the right instant and back", () => {
    expect(leagueWallClockToIso("2026-01-18", "14:00")).toBe("2026-01-18T13:00:00.000Z");
    expect(leagueWallClockToIso("2026-10-04", "14:00")).toBe("2026-10-04T12:00:00.000Z");
    expect(leagueParts("2026-01-18T13:00:00.000Z")).toEqual({ date: "2026-01-18", time: "14:00" });
    expect(leagueParts("2026-10-04T12:00:00.000Z")).toEqual({ date: "2026-10-04", time: "14:00" });
  });

  it("the spring gap moves forward; the autumn hour that exists twice is the first (summer time)", () => {
    // 2026-03-29 02:30 does not exist in Berlin.
    expect(leagueParts(leagueWallClockToIso("2026-03-29", "02:30"))).toEqual({ date: "2026-03-29", time: "03:30" });
    // 2026-10-25 02:30 exists twice: CEST (00:30Z) first.
    expect(leagueWallClockToIso("2026-10-25", "02:30")).toBe("2026-10-25T00:30:00.000Z");
    // Either side of the switch.
    expect(leagueWallClockToIso("2026-03-29", "01:00")).toBe("2026-03-29T00:00:00.000Z");
    expect(leagueWallClockToIso("2026-03-29", "04:00")).toBe("2026-03-29T02:00:00.000Z");
  });

  it("no time is midnight; an invalid date is null; no value shows empty", () => {
    expect(leagueWallClockToIso("2026-10-04", "")).toBe("2026-10-03T22:00:00.000Z");
    expect(leagueWallClockToIso("04.10.2026", "14:00")).toBeNull();
    expect(leagueParts(null)).toEqual({ date: "", time: "" });
    expect(leagueParts("nonsense")).toEqual({ date: "", time: "" });
  });

  it("a block names the league zone's day, not UTC's", () => {
    // 23:30 UTC on 3 Oct is 01:30 on 4 Oct in Berlin.
    expect(leagueDay(new Date("2026-10-03T23:30:00Z"))).toBe("2026-10-04");
  });
});
