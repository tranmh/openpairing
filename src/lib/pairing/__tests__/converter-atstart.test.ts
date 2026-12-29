import { describe, it, expect } from "vitest";
import { playersToPairingInput, teamsToPairingInput } from "../converter";

describe("playersToPairingInput — atStart snapshot preference", () => {
  it("uses ratingNationalAtStart when set, ignoring ratingNational", () => {
    const result = playersToPairingInput(
      [
        {
          id: "p1",
          ratingNational: 9999, // live, mutated post-snapshot
          ratingInternational: 0,
          ratingNationalAtStart: 1850,
          ratingInternationalAtStart: 0,
        },
      ],
      "NATIONAL_RATING",
    );
    expect(result[0].rating).toBe(1850);
  });

  it("falls back to ratingNational when ratingNationalAtStart is null (legacy / pre-R1)", () => {
    const result = playersToPairingInput(
      [
        {
          id: "p1",
          ratingNational: 1700,
          ratingInternational: 0,
          ratingNationalAtStart: null,
          ratingInternationalAtStart: null,
        },
      ],
      "NATIONAL_RATING",
    );
    expect(result[0].rating).toBe(1700);
  });

  it("treats omitted atStart fields as null (backwards compatible callers)", () => {
    const result = playersToPairingInput(
      [{ id: "p1", ratingNational: 1500, ratingInternational: 0 }],
      "NATIONAL_RATING",
    );
    expect(result[0].rating).toBe(1500);
  });
});

describe("teamsToPairingInput — atStart snapshot preference per member", () => {
  it("averages ratingNationalAtStart values, ignoring live ratingNational", () => {
    const result = teamsToPairingInput(
      [
        {
          id: "t1",
          members: [
            {
              boardNumber: 1,
              player: {
                ratingNational: 9999,
                ratingInternational: 0,
                ratingNationalAtStart: 2400,
                ratingInternationalAtStart: 0,
              },
            },
            {
              boardNumber: 2,
              player: {
                ratingNational: 9999,
                ratingInternational: 0,
                ratingNationalAtStart: 2200,
                ratingInternationalAtStart: 0,
              },
            },
          ],
        },
      ],
      2,
      "NATIONAL_RATING",
    );
    expect(result[0].rating).toBe(2300); // avg of 2400, 2200 — NOT 9999
  });

  it("falls back to live values when atStart is null on a member", () => {
    const result = teamsToPairingInput(
      [
        {
          id: "t1",
          members: [
            {
              boardNumber: 1,
              player: {
                ratingNational: 2000,
                ratingInternational: 0,
                ratingNationalAtStart: null,
                ratingInternationalAtStart: null,
              },
            },
            {
              boardNumber: 2,
              player: {
                ratingNational: 1800,
                ratingInternational: 0,
                ratingNationalAtStart: null,
                ratingInternationalAtStart: null,
              },
            },
          ],
        },
      ],
      2,
      "NATIONAL_RATING",
    );
    expect(result[0].rating).toBe(1900);
  });

  it("mixed members: some atStart, some null — uses atStart where set, live where null", () => {
    const result = teamsToPairingInput(
      [
        {
          id: "t1",
          members: [
            {
              boardNumber: 1,
              player: {
                ratingNational: 9999,
                ratingInternational: 0,
                ratingNationalAtStart: 2000, // wins
                ratingInternationalAtStart: 0,
              },
            },
            {
              boardNumber: 2,
              player: {
                ratingNational: 1800, // wins
                ratingInternational: 0,
                ratingNationalAtStart: null,
                ratingInternationalAtStart: null,
              },
            },
          ],
        },
      ],
      2,
      "NATIONAL_RATING",
    );
    expect(result[0].rating).toBe(1900); // (2000+1800)/2
  });
});
