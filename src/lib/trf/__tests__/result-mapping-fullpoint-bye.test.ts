import { describe, it, expect } from "vitest";
import { GameResult } from "@/generated/prisma/client";
import { mapTrfResult } from "../result-mapping";

/**
 * RISK: TRF16 defines 'F' (without opponent) as a FULL-POINT bye — the player
 * scores 1.0 (FIDE C.04 Annex-2 result codes: H = half-point-bye, F =
 * full-point-bye, U = pairing-allocated bye, Z/blank = zero-point-bye; same
 * table in the JaVaFo and bbpPairings TRF docs).
 *
 * result-mapping.ts (and the committed table in
 * docs/plans/trf-import-mode-a.md, pinned by result-mapping.test.ts) maps
 * `0000 - F` to ZERO_POINT_BYE instead, so an imported player with a
 * full-point bye loses a whole point in the recreated tournament.
 * Flagged in docs/qa/test-audit.md (RISK-019); fixed: opponent-less 'F'
 * now maps to BYE.
 */
describe("RISK: TRF16 'F' bye code is a full-point bye, not zero", () => {
  it("maps opponent-less F to a 1.0-point bye per TRF16", () => {
    const out = mapTrfResult({ color: "-", result: "F", hasOpponent: false });
    expect(out.result).toBe(GameResult.BYE);
  });
});
