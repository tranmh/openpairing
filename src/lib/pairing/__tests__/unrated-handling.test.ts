import { describe, it, expect } from "vitest";
import type { SortingDisplay, UnratedHandling } from "@/generated/prisma/client";
import {
  playersToPairingInput,
  teamsToPairingInput,
} from "../converter";
import { validatePairingInput } from "../preflight-validation";
import type { PairingPlayer } from "../types";

const SORT: SortingDisplay = "NAT_THEN_INT_RATING";

const rated = (id: string, ratingNational: number) => ({
  id,
  ratingNational,
  ratingInternational: 0,
  ratingNationalAtStart: null,
  ratingInternationalAtStart: null,
});

describe("playersToPairingInput honors unratedHandling policy", () => {
  const players = [
    rated("p1", 1800),
    rated("p2", 0), // unrated
    rated("p3", 1600),
  ];

  it("ESTIMATE_REQUIRED leaves rating 0 untouched (caller blocks via preflight)", () => {
    const out = playersToPairingInput(players, SORT, {
      unratedHandling: "ESTIMATE_REQUIRED",
      unratedDefaultRating: null,
    });
    expect(out.find((p) => p.id === "p2")?.rating).toBe(0);
  });

  it("SORT_TO_END leaves rating 0 untouched (engine and sort treat as lowest)", () => {
    const out = playersToPairingInput(players, SORT, {
      unratedHandling: "SORT_TO_END",
      unratedDefaultRating: null,
    });
    expect(out.find((p) => p.id === "p2")?.rating).toBe(0);
  });

  it("BLANKET_DEFAULT substitutes 0 → unratedDefaultRating at the boundary", () => {
    const out = playersToPairingInput(players, SORT, {
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: 800,
    });
    expect(out.find((p) => p.id === "p2")?.rating).toBe(800);
    // Rated players are untouched
    expect(out.find((p) => p.id === "p1")?.rating).toBe(1800);
    expect(out.find((p) => p.id === "p3")?.rating).toBe(1600);
  });

  it("BLANKET_DEFAULT without a configured default treats unrated as 0 (caller must validate)", () => {
    const out = playersToPairingInput(players, SORT, {
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: null,
    });
    // No silent fallback — input is invalid; surface as 0 so callers see it.
    expect(out.find((p) => p.id === "p2")?.rating).toBe(0);
  });

  it("substitution never mutates the input Player records", () => {
    const input = [rated("p1", 0)];
    const snapshot = JSON.parse(JSON.stringify(input));
    playersToPairingInput(input, SORT, {
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: 1200,
    });
    expect(input).toEqual(snapshot);
  });

  it("defaults to legacy behaviour when policy options are omitted", () => {
    const out = playersToPairingInput(players, SORT);
    // Backward-compat: missing options means no substitution.
    expect(out.find((p) => p.id === "p2")?.rating).toBe(0);
  });
});

describe("teamsToPairingInput honors unratedHandling for member ratings", () => {
  const mkMember = (boardNumber: number, ratingNational: number) => ({
    boardNumber,
    player: {
      ratingNational,
      ratingInternational: 0,
      ratingNationalAtStart: null,
      ratingInternationalAtStart: null,
    },
  });

  const teams = [
    {
      id: "t1",
      members: [mkMember(1, 1800), mkMember(2, 0)], // one unrated
    },
    {
      id: "t2",
      members: [mkMember(1, 1600), mkMember(2, 1500)],
    },
  ];

  it("BLANKET_DEFAULT substitutes for unrated members in team average", () => {
    const out = teamsToPairingInput(teams, 2, SORT, {
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: 800,
    });
    // t1: (1800 + 800) / 2 = 1300
    expect(out.find((t) => t.id === "t1")?.rating).toBe(1300);
    // t2 unchanged: (1600 + 1500) / 2 = 1550
    expect(out.find((t) => t.id === "t2")?.rating).toBe(1550);
  });

  it("SORT_TO_END preserves 0 for unrated members (average drops accordingly)", () => {
    const out = teamsToPairingInput(teams, 2, SORT, {
      unratedHandling: "SORT_TO_END",
      unratedDefaultRating: null,
    });
    // t1: (1800 + 0) / 2 = 900
    expect(out.find((t) => t.id === "t1")?.rating).toBe(900);
  });
});

describe("validatePairingInput branches on unratedHandling policy", () => {
  const pairingPlayers: PairingPlayer[] = [
    { id: "p1", rating: 1800 },
    { id: "p2", rating: 0 },
    { id: "p3", rating: 1600 },
  ];
  const rawPlayers = [
    { id: "p1", name: "Alice" },
    { id: "p2", name: "Bob" },
    { id: "p3", name: "Carol" },
  ];

  const cases: Array<{ policy: UnratedHandling; expectBlock: boolean; reason: string }> = [
    {
      policy: "ESTIMATE_REQUIRED",
      expectBlock: true,
      reason: "today's preflight — arbiter must enter an estimate before R1",
    },
    {
      policy: "SORT_TO_END",
      expectBlock: false,
      reason: "FIDE-legal: treat unrated as lowest, drop rating-based tiebreaks",
    },
    {
      policy: "BLANKET_DEFAULT",
      expectBlock: false,
      reason: "FIDE-legal: substitute declared default — but only when default is configured",
    },
  ];

  for (const { policy, expectBlock, reason } of cases) {
    it(`${policy} → ${expectBlock ? "BLOCK" : "PASS"} (${reason})`, () => {
      const err = validatePairingInput(pairingPlayers, SORT, rawPlayers, {
        unratedHandling: policy,
        unratedDefaultRating: policy === "BLANKET_DEFAULT" ? 800 : null,
      });
      if (expectBlock) {
        expect(err).not.toBeNull();
        expect(err?.code).toBe("NO_RATING_FOR_DISPLAY");
        expect(err?.affectedNames).toContain("Bob");
      } else {
        expect(err).toBeNull();
      }
    });
  }

  it("BLANKET_DEFAULT without a configured default still blocks", () => {
    const err = validatePairingInput(pairingPlayers, SORT, rawPlayers, {
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: null,
    });
    expect(err).not.toBeNull();
    expect(err?.code).toBe("BLANKET_DEFAULT_NOT_CONFIGURED");
  });

  it("returns null when no players are unrated, regardless of policy", () => {
    const allRated: PairingPlayer[] = [
      { id: "p1", rating: 1800 },
      { id: "p2", rating: 1700 },
    ];
    for (const policy of ["ESTIMATE_REQUIRED", "SORT_TO_END", "BLANKET_DEFAULT"] as const) {
      expect(
        validatePairingInput(allRated, SORT, [{ id: "p1", name: "a" }, { id: "p2", name: "b" }], {
          unratedHandling: policy,
          unratedDefaultRating: 800,
        }),
      ).toBeNull();
    }
  });

  it("defaults to ESTIMATE_REQUIRED behavior when policy is omitted (back-compat)", () => {
    const err = validatePairingInput(pairingPlayers, SORT, rawPlayers);
    expect(err).not.toBeNull();
    expect(err?.code).toBe("NO_RATING_FOR_DISPLAY");
  });
});
