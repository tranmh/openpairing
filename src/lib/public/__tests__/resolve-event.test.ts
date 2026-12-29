/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

// resolvePublicEvent had NO test coverage before this suite.

const mockFindFirst = vi.fn();
const mockPlayerCount = vi.fn();
const mockPlayerFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    event: { findFirst: (...a: unknown[]) => mockFindFirst(...a) },
    player: {
      count: (...a: unknown[]) => mockPlayerCount(...a),
      findMany: (...a: unknown[]) => mockPlayerFindMany(...a),
    },
  },
}));

import { countEventParticipants, resolvePublicEvent } from "../resolve-event";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolvePublicEvent", () => {
  it("queries by publicSlug OR id and orders sub-tournaments by name", async () => {
    mockFindFirst.mockResolvedValue({ id: "ev1", tournaments: [] });
    await resolvePublicEvent("summer-series");
    const args = mockFindFirst.mock.calls[0][0];
    expect(args.where).toEqual({ OR: [{ publicSlug: "summer-series" }, { id: "summer-series" }] });
    expect(args.include.tournaments.orderBy).toEqual({ name: "asc" });
  });

  it("returns the event row (with sub-tournaments) when found", async () => {
    const row = { id: "ev1", name: "Summer Series", tournaments: [{ id: "t1" }] };
    mockFindFirst.mockResolvedValue(row);
    const result = await resolvePublicEvent("summer-series");
    expect(result).toBe(row);
  });

  it("throws the Next.js not-found signal when no event matches", async () => {
    mockFindFirst.mockResolvedValue(null);
    await expect(resolvePublicEvent("missing")).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });
});

describe("countEventParticipants — a player moved within the event counts once", () => {
  // Phase 4 move: A keeps a withdrawn row, B has the person's new row.
  const person = {
    name: "Anna Example",
    birthDate: null,
    userId: "u1",
    fideId: "123",
    nationalId: null,
    pkz: null,
    dwzIndex: null,
    email: null,
    tournament: { eventId: "ev1" },
  };
  const tournaments = [
    { id: "tA", _count: { players: 10 } },
    { id: "tB", _count: { players: 20 } },
  ];

  it("subtracts the moved-out row from the sum of the per-tournament counts", async () => {
    mockPlayerCount.mockResolvedValue(1);
    mockPlayerFindMany.mockResolvedValue([
      { ...person, id: "pA", tournamentId: "tA", active: false, withdrawnAt: new Date("2026-11-20") },
      { ...person, id: "pB", tournamentId: "tB", active: true, withdrawnAt: null },
    ]);
    expect(await countEventParticipants(tournaments)).toBe(29);
    expect(mockPlayerFindMany.mock.calls[0][0].where).toEqual({ tournamentId: { in: ["tA", "tB"] } });
  });

  it("a normal withdrawn player (no second row) still counts", async () => {
    mockPlayerCount.mockResolvedValue(1);
    mockPlayerFindMany.mockResolvedValue([
      { ...person, id: "pA", tournamentId: "tA", active: false, withdrawnAt: new Date("2026-11-20") },
    ]);
    expect(await countEventParticipants(tournaments)).toBe(30);
  });

  it("no withdrawn row → the plain sum, without loading the rows", async () => {
    mockPlayerCount.mockResolvedValue(0);
    expect(await countEventParticipants(tournaments)).toBe(30);
    expect(mockPlayerFindMany).not.toHaveBeenCalled();
  });

  it("no tournaments → 0 without a query", async () => {
    expect(await countEventParticipants([])).toBe(0);
    expect(mockPlayerCount).not.toHaveBeenCalled();
  });
});
