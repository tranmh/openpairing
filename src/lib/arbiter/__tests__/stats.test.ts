import { describe, it, expect } from "vitest";
import { ARBITER_STATS_PLAYER_SELECT, buildArbiterStats } from "../stats";

const person = {
  name: "Anna Example",
  birthDate: null,
  userId: "u1",
  fideId: "123",
  nationalId: null,
  pkz: null,
  dwzIndex: null,
  email: null,
  federation: "GER",
};

const tournaments = [
  { federation: "GER", dateFrom: new Date("2026-11-01"), organizer: "SV Example" },
  { federation: "AUT", dateFrom: new Date("2025-05-01"), organizer: "SV Example" },
];

describe("buildArbiterStats", () => {
  it("a player moved within an event (A's withdrawn row + B's row) is one player", () => {
    const stats = buildArbiterStats({
      tournaments,
      players: [
        { ...person, id: "pA", tournamentId: "tA", active: false, withdrawnAt: new Date("2026-11-20"), tournament: { eventId: "ev1" } },
        { ...person, id: "pB", tournamentId: "tB", active: true, withdrawnAt: null, tournament: { eventId: "ev1" } },
      ],
      totalGames: 7,
    });
    expect(stats.totalPlayers).toBe(1);
    expect(stats.totalGames).toBe(7);
  });

  it("a normal withdrawn player and players without an event count as before", () => {
    const stats = buildArbiterStats({
      tournaments,
      players: [
        { ...person, id: "pA", tournamentId: "tA", active: false, withdrawnAt: new Date("2026-11-20"), tournament: { eventId: "ev1" } },
        { ...person, id: "x", userId: "u2", fideId: "9", name: "Bert", tournamentId: "tC", active: true, withdrawnAt: null, tournament: { eventId: null } },
        { ...person, id: "y", userId: "u2", fideId: "9", name: "Bert", tournamentId: "tD", active: false, withdrawnAt: new Date(), tournament: { eventId: null } },
      ],
      totalGames: 0,
    });
    expect(stats.totalPlayers).toBe(3);
  });

  it("keeps the other figures: tournaments, federations, years, organisers", () => {
    const stats = buildArbiterStats({
      tournaments,
      players: [{ ...person, federation: "FRA", id: "p", tournamentId: "tA", active: true, withdrawnAt: null, tournament: { eventId: null } }],
      totalGames: 3,
    });
    expect(stats).toEqual({
      tournamentsHosted: 2,
      totalPlayers: 1,
      totalGames: 3,
      federationsCovered: 3,
      yearsActive: 2,
      earliestYear: 2025,
      organisers: [{ name: "SV Example", count: 2 }],
    });
  });

  it("selects the federation and what the moved-out rule needs", () => {
    expect(ARBITER_STATS_PLAYER_SELECT).toMatchObject({
      federation: true,
      active: true,
      withdrawnAt: true,
      userId: true,
      fideId: true,
      tournament: { select: { eventId: true } },
    });
  });
});
