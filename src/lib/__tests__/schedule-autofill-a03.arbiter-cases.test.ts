/**
 * The schedule tab's "auto-fill": the arbiter enters the first round's date and
 * time and an interval; round k starts (k - 1) intervals later. Asserted in
 * the machine's own time zone (the start is read as local wall-clock time,
 * like the browser does); counted in wall-clock time, so the cases hold in
 * any time zone, across DST switches too.
 */
import { describe, expect, it } from "vitest";
import { generateScheduleDates } from "@/lib/schedule-autofill";

const local = (iso: string) => {
  const d = new Date(iso);
  return {
    y: d.getFullYear(),
    m: d.getMonth() + 1,
    d: d.getDate(),
    h: d.getHours(),
    min: d.getMinutes(),
  };
};

describe("generateScheduleDates: the rounds an arbiter plans", () => {
  it("a weekend open, 5 rounds every 5 hours from Saturday 10:00: 10, 15, 20, Sunday 01:00, 06:00", () => {
    const s = generateScheduleDates({ startDate: "2026-06-13", startTime: "10:00", intervalHours: 5, roundCount: 5 });
    expect(s.map((e) => local(e.dateTime))).toEqual([
      { y: 2026, m: 6, d: 13, h: 10, min: 0 },
      { y: 2026, m: 6, d: 13, h: 15, min: 0 },
      { y: 2026, m: 6, d: 13, h: 20, min: 0 },
      { y: 2026, m: 6, d: 14, h: 1, min: 0 },
      { y: 2026, m: 6, d: 14, h: 6, min: 0 },
    ]);
  });

  it("a club championship, 9 rounds weekly on Fridays at 19:30", () => {
    const s = generateScheduleDates({ startDate: "2026-09-04", startTime: "19:30", intervalHours: 168, roundCount: 9 });
    expect(s).toHaveLength(9);
    s.forEach((e, i) => {
      const t = local(e.dateTime);
      expect(new Date(e.dateTime).getDay()).toBe(5);
      expect([t.h, t.min]).toEqual([19, 30]);
      expect(e.roundNumber).toBe(i + 1);
    });
    expect(local(s[8].dateTime)).toMatchObject({ y: 2026, m: 10, d: 30 });
  });

  it("a blitz event: 11 rounds every 15 minutes from 14:00 ends at 16:30", () => {
    const s = generateScheduleDates({ startDate: "2026-07-01", startTime: "14:00", intervalHours: 0.25, roundCount: 11 });
    expect(local(s[10].dateTime)).toEqual({ y: 2026, m: 7, d: 1, h: 16, min: 30 });
  });

  it("every 2 days across the end of February in a leap year: 28 Feb, 1 Mar, 3 Mar (2028)", () => {
    const s = generateScheduleDates({ startDate: "2028-02-28", startTime: "09:00", intervalHours: 24, roundCount: 4 });
    expect(s.map((e) => `${local(e.dateTime).m}-${local(e.dateTime).d}`)).toEqual(["2-28", "2-29", "3-1", "3-2"]);
  });

  it("daily over New Year: 31 Dec, 1 Jan, 2 Jan of the next year", () => {
    const s = generateScheduleDates({ startDate: "2026-12-31", startTime: "11:00", intervalHours: 24, roundCount: 3 });
    expect(s.map((e) => local(e.dateTime))).toEqual([
      { y: 2026, m: 12, d: 31, h: 11, min: 0 },
      { y: 2027, m: 1, d: 1, h: 11, min: 0 },
      { y: 2027, m: 1, d: 2, h: 11, min: 0 },
    ]);
  });

  it("a start at midnight and one just before midnight roll into the right day", () => {
    const a = generateScheduleDates({ startDate: "2026-05-10", startTime: "00:00", intervalHours: 24, roundCount: 2 });
    expect(local(a[0].dateTime)).toEqual({ y: 2026, m: 5, d: 10, h: 0, min: 0 });
    const b = generateScheduleDates({ startDate: "2026-05-10", startTime: "23:59", intervalHours: 1, roundCount: 2 });
    expect(local(b[1].dateTime)).toEqual({ y: 2026, m: 5, d: 11, h: 0, min: 59 });
  });

  it("the maximum of 99 rounds: numbered 1..99, the last one 98 intervals after the first", () => {
    const s = generateScheduleDates({ startDate: "2026-01-05", startTime: "18:00", intervalHours: 3, roundCount: 99 });
    expect(s.map((e) => e.roundNumber)).toEqual(Array.from({ length: 99 }, (_, i) => i + 1));
    expect(new Date(s[98].dateTime).getTime() - new Date(s[0].dateTime).getTime()).toBe(98 * 3 * 3600 * 1000);
  });

  it("every entry is an ISO timestamp in UTC that parses back to itself", () => {
    const s = generateScheduleDates({ startDate: "2026-04-20", startTime: "08:15", intervalHours: 24, roundCount: 3 });
    for (const e of s) {
      expect(e.dateTime).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(new Date(e.dateTime).toISOString()).toBe(e.dateTime);
    }
  });

  it("a single-round event (a simul): just round 1 at the start", () => {
    const s = generateScheduleDates({ startDate: "2026-08-08", startTime: "16:00", intervalHours: 24, roundCount: 1 });
    expect(s).toHaveLength(1);
    expect(local(s[0].dateTime)).toEqual({ y: 2026, m: 8, d: 8, h: 16, min: 0 });
  });

  it.each([
    ["spring (EU 29 Mar 2026, US 8 Mar 2026)", "2026-03-05", 168, 4],
    ["autumn (EU 25 Oct 2026, US 1 Nov 2026)", "2026-10-20", 24, 14],
  ] as [string, string, number, number][])(
    "a schedule across the %s DST switch keeps the time of day of every round (regression: moved by an hour)",
    (_season, startDate, intervalHours, roundCount) => {
      const s = generateScheduleDates({ startDate, startTime: "19:30", intervalHours, roundCount });
      for (const e of s) expect([local(e.dateTime).h, local(e.dateTime).min]).toEqual([19, 30]);
      const days = s.map((e) => Math.round((new Date(e.dateTime).setHours(0, 0, 0, 0) - new Date(s[0].dateTime).setHours(0, 0, 0, 0)) / 86_400_000));
      expect(days).toEqual(s.map((_, i) => (i * intervalHours) / 24));
    },
  );
});

describe("generateScheduleDates: intervals shorter than a day are elapsed time", () => {
  it("rounds every hour through the night of a DST switch stay one hour apart (no two rounds at one time)", () => {
    for (const startDate of ["2026-03-28", "2026-03-07", "2026-10-24", "2026-10-31"]) {
      const s = generateScheduleDates({ startDate, startTime: "22:30", intervalHours: 1, roundCount: 8 });
      const times = s.map((e) => new Date(e.dateTime).getTime());
      for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBe(3600 * 1000);
    }
  });

  it("a 36-hour interval is elapsed time too: 36 h between consecutive rounds", () => {
    const s = generateScheduleDates({ startDate: "2026-03-27", startTime: "10:00", intervalHours: 36, roundCount: 3 });
    const times = s.map((e) => new Date(e.dateTime).getTime());
    expect(times[1] - times[0]).toBe(36 * 3600 * 1000);
    expect(times[2] - times[1]).toBe(36 * 3600 * 1000);
  });
});
