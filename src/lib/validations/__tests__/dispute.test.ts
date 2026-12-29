import { describe, it, expect } from "vitest";
import { resultDisputeRequestSchema } from "../dispute";

const minimalIndividual = {
  pairingId: "p1",
  raisedByPlayerId: "player-1",
  claimedResult: "WHITE_WIN" as const,
  reason: "I had black, not white",
};

const minimalTeam = {
  boardPairingId: "bp1",
  raisedByPlayerId: "player-1",
  claimedResult: "DRAW" as const,
  reason: "We agreed a draw",
};

describe("resultDisputeRequestSchema — happy paths", () => {
  it("accepts an individual-pairing dispute", () => {
    const out = resultDisputeRequestSchema.parse(minimalIndividual);
    expect(out.pairingId).toBe("p1");
    expect(out.boardPairingId).toBeUndefined();
  });

  it("accepts a team-pairing dispute", () => {
    const out = resultDisputeRequestSchema.parse(minimalTeam);
    expect(out.boardPairingId).toBe("bp1");
    expect(out.pairingId).toBeUndefined();
  });

  it("accepts long but valid reason", () => {
    const out = resultDisputeRequestSchema.parse({
      ...minimalIndividual,
      reason: "x".repeat(2000),
    });
    expect(out.reason.length).toBe(2000);
  });
});

describe("resultDisputeRequestSchema — exclusivity of pairingId vs boardPairingId", () => {
  it("rejects when neither is set", () => {
    expect(() =>
      resultDisputeRequestSchema.parse({
        raisedByPlayerId: "player-1",
        claimedResult: "WHITE_WIN",
        reason: "no",
      })
    ).toThrow();
  });

  it("rejects when both are set", () => {
    expect(() =>
      resultDisputeRequestSchema.parse({
        pairingId: "p1",
        boardPairingId: "bp1",
        raisedByPlayerId: "player-1",
        claimedResult: "DRAW",
        reason: "ambiguous",
      })
    ).toThrow();
  });
});

describe("resultDisputeRequestSchema — field validation", () => {
  it("rejects missing raisedByPlayerId", () => {
    expect(() =>
      resultDisputeRequestSchema.parse({
        pairingId: "p1",
        claimedResult: "DRAW",
        reason: "...",
      })
    ).toThrow();
  });

  it("rejects unknown GameResult", () => {
    expect(() =>
      resultDisputeRequestSchema.parse({
        ...minimalIndividual,
        claimedResult: "UNKNOWN" as never,
      })
    ).toThrow();
  });

  it("rejects empty reason", () => {
    expect(() =>
      resultDisputeRequestSchema.parse({ ...minimalIndividual, reason: "" })
    ).toThrow();
  });

  it("rejects reason longer than 2000 chars", () => {
    expect(() =>
      resultDisputeRequestSchema.parse({
        ...minimalIndividual,
        reason: "x".repeat(2001),
      })
    ).toThrow();
  });

  it("rejects empty pairingId string", () => {
    expect(() =>
      resultDisputeRequestSchema.parse({
        pairingId: "",
        raisedByPlayerId: "p",
        claimedResult: "DRAW",
        reason: "ok",
      })
    ).toThrow();
  });

  it("accepts every result the dispute UI offers (3 game results + 4 forfeits)", () => {
    // Must stay in sync with the options rendered by
    // src/components/public/portal-result-dispute.tsx.
    const results = [
      "WHITE_WIN",
      "BLACK_WIN",
      "DRAW",
      "WHITE_WIN_FORFEIT",
      "BLACK_WIN_FORFEIT",
      "DOUBLE_FORFEIT",
      "DRAW_FORFEIT",
    ] as const;
    for (const r of results) {
      const out = resultDisputeRequestSchema.parse({
        ...minimalIndividual,
        claimedResult: r,
      });
      expect(out.claimedResult).toBe(r);
    }
  });

  it.each(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE", "NOT_PLAYED"] as const)(
    "rejects non-game claimedResult %s (bye/unplayed states are not disputable outcomes)",
    (r) => {
      expect(() =>
        resultDisputeRequestSchema.parse({
          ...minimalIndividual,
          claimedResult: r as never,
        }),
      ).toThrow();
    },
  );
});
