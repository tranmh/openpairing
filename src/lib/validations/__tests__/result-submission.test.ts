import { describe, it, expect } from "vitest";
import {
  resultSubmissionSchema,
  resultConfirmSchema,
  resultDisputeSchema,
  resultSubmissionApprovalSchema,
} from "../result-submission";

describe("resultSubmissionSchema", () => {
  it("accepts WHITE_WIN", () => {
    const result = resultSubmissionSchema.parse({
      pairingId: "pairing-1",
      claimedResult: "WHITE_WIN",
      playerId: "player-1",
    });
    expect(result.claimedResult).toBe("WHITE_WIN");
  });

  it("accepts BLACK_WIN", () => {
    const result = resultSubmissionSchema.parse({
      pairingId: "pairing-1",
      claimedResult: "BLACK_WIN",
      playerId: "player-1",
    });
    expect(result.claimedResult).toBe("BLACK_WIN");
  });

  it("accepts DRAW", () => {
    const result = resultSubmissionSchema.parse({
      pairingId: "pairing-1",
      claimedResult: "DRAW",
      playerId: "player-1",
    });
    expect(result.claimedResult).toBe("DRAW");
  });

  it("rejects forfeit results (WHITE_WIN_FORFEIT)", () => {
    expect(() =>
      resultSubmissionSchema.parse({
        pairingId: "pairing-1",
        claimedResult: "WHITE_WIN_FORFEIT",
        playerId: "player-1",
      })
    ).toThrow();
  });

  it("rejects forfeit results (BLACK_WIN_FORFEIT)", () => {
    expect(() =>
      resultSubmissionSchema.parse({
        pairingId: "pairing-1",
        claimedResult: "BLACK_WIN_FORFEIT",
        playerId: "player-1",
      })
    ).toThrow();
  });

  it("rejects DOUBLE_FORFEIT", () => {
    expect(() =>
      resultSubmissionSchema.parse({
        pairingId: "pairing-1",
        claimedResult: "DOUBLE_FORFEIT",
        playerId: "player-1",
      })
    ).toThrow();
  });

  it("rejects BYE", () => {
    expect(() =>
      resultSubmissionSchema.parse({
        pairingId: "pairing-1",
        claimedResult: "BYE",
        playerId: "player-1",
      })
    ).toThrow();
  });

  it("rejects HALF_POINT_BYE", () => {
    expect(() =>
      resultSubmissionSchema.parse({
        pairingId: "pairing-1",
        claimedResult: "HALF_POINT_BYE",
        playerId: "player-1",
      })
    ).toThrow();
  });

  it("rejects ZERO_POINT_BYE", () => {
    expect(() =>
      resultSubmissionSchema.parse({
        pairingId: "pairing-1",
        claimedResult: "ZERO_POINT_BYE",
        playerId: "player-1",
      })
    ).toThrow();
  });

  it("rejects lowercase result values", () => {
    expect(() =>
      resultSubmissionSchema.parse({
        pairingId: "pairing-1",
        claimedResult: "white_win",
        playerId: "player-1",
      })
    ).toThrow();
  });

  it("rejects NOT_PLAYED", () => {
    expect(() =>
      resultSubmissionSchema.parse({
        pairingId: "pairing-1",
        claimedResult: "NOT_PLAYED",
        playerId: "player-1",
      })
    ).toThrow();
  });

  it("requires pairingId", () => {
    expect(() =>
      resultSubmissionSchema.parse({
        pairingId: "",
        claimedResult: "DRAW",
        playerId: "player-1",
      })
    ).toThrow();
  });

  it("requires playerId", () => {
    expect(() =>
      resultSubmissionSchema.parse({
        pairingId: "pairing-1",
        claimedResult: "DRAW",
        playerId: "",
      })
    ).toThrow();
  });
});

describe("resultConfirmSchema", () => {
  it("accepts valid submission ID", () => {
    const result = resultConfirmSchema.parse({
      resultSubmissionId: "sub-123",
    });
    expect(result.resultSubmissionId).toBe("sub-123");
  });

  it("rejects empty submission ID", () => {
    expect(() =>
      resultConfirmSchema.parse({ resultSubmissionId: "" })
    ).toThrow();
  });
});

describe("resultDisputeSchema", () => {
  it("accepts valid submission ID", () => {
    const result = resultDisputeSchema.parse({
      resultSubmissionId: "sub-456",
    });
    expect(result.resultSubmissionId).toBe("sub-456");
  });

  it("rejects empty submission ID", () => {
    expect(() =>
      resultDisputeSchema.parse({ resultSubmissionId: "" })
    ).toThrow();
  });
});

describe("resultSubmissionApprovalSchema", () => {
  it("accepts APPROVE action", () => {
    const result = resultSubmissionApprovalSchema.parse({
      action: "APPROVE",
    });
    expect(result.action).toBe("APPROVE");
  });

  it("accepts OVERRIDE action with result", () => {
    const result = resultSubmissionApprovalSchema.parse({
      action: "OVERRIDE",
      result: "WHITE_WIN",
    });
    expect(result.action).toBe("OVERRIDE");
    expect(result.result).toBe("WHITE_WIN");
  });

  it("accepts OVERRIDE with forfeit results (arbiter can use all results)", () => {
    const result = resultSubmissionApprovalSchema.parse({
      action: "OVERRIDE",
      result: "WHITE_WIN_FORFEIT",
    });
    expect(result.result).toBe("WHITE_WIN_FORFEIT");
  });

  it("accepts OVERRIDE with DRAW_FORFEIT (kampfloses Remis)", () => {
    const result = resultSubmissionApprovalSchema.parse({
      action: "OVERRIDE",
      result: "DRAW_FORFEIT",
    });
    expect(result.result).toBe("DRAW_FORFEIT");
  });

  it("accepts OVERRIDE with DOUBLE_FORFEIT", () => {
    const result = resultSubmissionApprovalSchema.parse({
      action: "OVERRIDE",
      result: "DOUBLE_FORFEIT",
    });
    expect(result.result).toBe("DOUBLE_FORFEIT");
  });

  it("rejects invalid action", () => {
    expect(() =>
      resultSubmissionApprovalSchema.parse({ action: "REJECT" })
    ).toThrow();
  });
});
