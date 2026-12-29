import { describe, expect, it } from "vitest";
import { isoDateTime, matchDayPutSchema, seasonCalendarPutSchema } from "../match-facts";

// Phase 3 review finding 11: an instant is sent with its offset — a bare wall
// clock would be read in the server's zone.
describe("league date-time validation", () => {
  it("accepts an ISO instant with Z or an offset", () => {
    for (const v of ["2026-10-04T12:00:00Z", "2026-10-04T12:00:00.000Z", "2026-10-04T14:00+02:00", "2026-10-04T14:00:00.5-05:00"]) {
      expect(isoDateTime.safeParse(v).success, v).toBe(true);
    }
  });

  it("refuses a wall clock without an offset, a date alone and garbage", () => {
    for (const v of ["2026-10-04T12:00", "2026-10-04T12:00:00", "2026-10-04", "04.10.2026 14:00", "2026-13-40T12:00:00Z"]) {
      expect(isoDateTime.safeParse(v).success, v).toBe(false);
    }
    expect(matchDayPutSchema.safeParse({ dateTime: "2026-10-04T12:00" }).success).toBe(false);
  });

  it("the season calendar takes an optional replace flag", () => {
    const base = { divisions: [{ tournamentId: "d1", matchDays: [{ roundNumber: 1, dateTime: "2026-10-04T12:00:00Z" }] }] };
    expect(seasonCalendarPutSchema.parse(base).replace).toBeUndefined();
    expect(seasonCalendarPutSchema.parse({ ...base, replace: true }).replace).toBe(true);
  });
});
