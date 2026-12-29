import { describe, it, expect } from "vitest";
import { buildKoRoundLabel } from "../round-label";

// Identity translator: returns the key itself, optionally suffixed with the
// params, so we can assert on key + params without pulling in the next-intl
// runtime. Mirrors the convention in `ranking.test.ts`.
const idTranslator = (key: string, params?: Record<string, unknown>): string => {
  if (params && Object.keys(params).length > 0) {
    return `${key}:${JSON.stringify(params)}`;
  }
  return key;
};

describe("buildKoRoundLabel", () => {
  it("returns roundLabel.final for the final, no tiebreak", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "WINNER",
          koRoundIndex: 2,
          koTiebreakStage: null,
        },
        3,
        idTranslator,
      ),
    ).toBe("roundLabel.final");
  });

  it("returns roundLabel.semiFinal for semi-final, no tiebreak", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "WINNER",
          koRoundIndex: 1,
          koTiebreakStage: null,
        },
        3,
        idTranslator,
      ),
    ).toBe("roundLabel.semiFinal");
  });

  it("appends tiebreakStageSuffix.rapid for final + RAPID tiebreak", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "WINNER",
          koRoundIndex: 2,
          koTiebreakStage: "RAPID",
        },
        3,
        idTranslator,
      ),
    ).toBe("roundLabel.final — tiebreakStageSuffix.rapid");
  });

  it("appends tiebreakStageSuffix.blitz for semi-final + BLITZ tiebreak", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "WINNER",
          koRoundIndex: 1,
          koTiebreakStage: "BLITZ",
        },
        3,
        idTranslator,
      ),
    ).toBe("roundLabel.semiFinal — tiebreakStageSuffix.blitz");
  });

  it("appends tiebreakStageSuffix.armageddon for quarter-final + ARMAGEDDON tiebreak", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "WINNER",
          koRoundIndex: 0,
          koTiebreakStage: "ARMAGEDDON",
        },
        3,
        idTranslator,
      ),
    ).toBe("roundLabel.quarterFinal — tiebreakStageSuffix.armageddon");
  });

  it("appends suffix to roundOf with n=16 for round-of-16 + RAPID tiebreak", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "WINNER",
          koRoundIndex: 0,
          koTiebreakStage: "RAPID",
        },
        4,
        idTranslator,
      ),
    ).toBe('roundLabel.roundOf:{"n":16} — tiebreakStageSuffix.rapid');
  });

  it("returns the THIRD_PLACE label for third-place match, no tiebreak", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "THIRD_PLACE",
          koRoundIndex: 0,
          koTiebreakStage: null,
        },
        3,
        idTranslator,
      ),
    ).toBe("roundLabel.thirdPlace");
  });

  it("returns roundLabel.grandFinal for GRAND_FINAL, no tiebreak", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "GRAND_FINAL",
          koRoundIndex: 0,
          koTiebreakStage: null,
        },
        1,
        idTranslator,
      ),
    ).toBe("roundLabel.grandFinal");
  });

  it("returns roundLabel.loserRound with n=2 for LOSER bracket round 2, no tiebreak", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "LOSER",
          koRoundIndex: 1,
          koTiebreakStage: null,
        },
        4,
        idTranslator,
      ),
    ).toBe('roundLabel.loserRound:{"n":2}');
  });

  it("appends suffix to GRAND_FINAL when tiebreak stage is set", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "GRAND_FINAL",
          koRoundIndex: 0,
          koTiebreakStage: "RAPID",
        },
        1,
        idTranslator,
      ),
    ).toBe("roundLabel.grandFinal — tiebreakStageSuffix.rapid");
  });

  it("appends suffix to THIRD_PLACE when tiebreak stage is set", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "THIRD_PLACE",
          koRoundIndex: 0,
          koTiebreakStage: "BLITZ",
        },
        3,
        idTranslator,
      ),
    ).toBe("roundLabel.thirdPlace — tiebreakStageSuffix.blitz");
  });

  it("appends suffix to LOSER round when tiebreak stage is set", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "LOSER",
          koRoundIndex: 0,
          koTiebreakStage: "ARMAGEDDON",
        },
        3,
        idTranslator,
      ),
    ).toBe(
      'roundLabel.loserRound:{"n":1} — tiebreakStageSuffix.armageddon',
    );
  });

  it("treats null/undefined koBracketType as WINNER bracket", () => {
    // Older rounds may have NULL koBracketType; should be treated as WINNER.
    expect(
      buildKoRoundLabel(
        {
          koBracketType: null,
          koRoundIndex: 2,
          koTiebreakStage: null,
        },
        3,
        idTranslator,
      ),
    ).toBe("roundLabel.final");
  });
});
