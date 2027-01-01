import { describe, expect, it } from "vitest";
import {
  isLiveTournament,
  isOverdueTournament,
  recentResultSince,
  todayAsStoredDay,
} from "../live-status";

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date("2026-06-14T10:00:00Z");
const t = (dateFrom: string | null, dateTo: string | null, over = {}) => ({
  status: "IN_PROGRESS",
  dateFrom: dateFrom ? day(dateFrom) : null,
  dateTo: dateTo ? day(dateTo) : null,
  hasRecentResult: false,
  ...over,
});

describe("isLiveTournament", () => {
  it("is live on a day of a short tournament, the first and the last included", () => {
    expect(isLiveTournament(t("2026-06-14", "2026-06-14"), NOW)).toBe(true);
    expect(isLiveTournament(t("2026-06-14", null), NOW)).toBe(true);
    expect(isLiveTournament(t("2026-06-10", "2026-06-14"), NOW)).toBe(true);
    expect(isLiveTournament(t("2026-06-14", "2026-06-20"), NOW)).toBe(true);
  });

  it("is not live when the period is past or still to come", () => {
    expect(isLiveTournament(t("2026-06-10", "2026-06-13"), NOW)).toBe(false);
    expect(isLiveTournament(t("2026-06-15", "2026-06-16"), NOW)).toBe(false);
    expect(isLiveTournament(t(null, null), NOW)).toBe(false);
  });

  it("is not live inside a period of months, unless a result came in", () => {
    expect(isLiveTournament(t("2026-01-10", "2026-12-10"), NOW)).toBe(false);
    expect(isLiveTournament(t("2026-01-10", "2026-12-10", { hasRecentResult: true }), NOW)).toBe(true);
  });

  it("counts a period of 14 days as played daily, 15 days not", () => {
    expect(isLiveTournament(t("2026-06-07", "2026-06-20"), NOW)).toBe(true);
    expect(isLiveTournament(t("2026-06-07", "2026-06-21"), NOW)).toBe(false);
  });

  it("is live after the end date while results still come in", () => {
    expect(isLiveTournament(t("2026-06-10", "2026-06-13", { hasRecentResult: true }), NOW)).toBe(true);
  });

  it("is never live unless the status is IN_PROGRESS", () => {
    for (const status of ["SETUP", "COMPLETED"]) {
      expect(isLiveTournament(t("2026-06-14", "2026-06-14", { status, hasRecentResult: true }), NOW)).toBe(false);
    }
  });

  it("changes the day at midnight in Germany, not in UTC", () => {
    const afterMidnight = new Date("2026-06-14T22:30:00Z"); // 00:30 on the 15th in Berlin
    expect(isLiveTournament(t("2026-06-14", "2026-06-14"), afterMidnight)).toBe(false);
    expect(isLiveTournament(t("2026-06-15", "2026-06-15"), afterMidnight)).toBe(true);
    expect(todayAsStoredDay(afterMidnight)).toEqual(day("2026-06-15"));
  });

  it("looks back 48 hours for a result", () => {
    expect(recentResultSince(NOW)).toEqual(new Date("2026-06-12T10:00:00Z"));
  });
});

describe("isOverdueTournament", () => {
  it("tells about a running tournament whose end date is past, and only that", () => {
    expect(isOverdueTournament(t("2026-06-10", "2026-06-13"), NOW)).toBe(true);
    expect(isOverdueTournament(t("2026-06-10", "2026-06-14"), NOW)).toBe(false);
    expect(isOverdueTournament(t("2026-06-10", null), NOW)).toBe(false);
    expect(isOverdueTournament(t("2026-06-10", "2026-06-13", { status: "COMPLETED" }), NOW)).toBe(false);
  });
});
