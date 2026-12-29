// The client's list of "changed during generation" refusal codes
// (round-logic.ts, client-safe) is the server's (src/lib/stages/stage-status.ts).
import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  PARTICIPANTS_CHANGED_DURING_GENERATION_CODE,
  ROUNDS_CHANGED_DURING_GENERATION_CODE,
  TYPE_CHANGED_DURING_GENERATION_CODE,
} from "@/lib/stages/stage-status";
import { ENTRANTS_CHANGED_CODE } from "@/lib/pairing/round-generation/entrants-check";
import { CONCURRENT_CHANGE_REFUSAL_CODES } from "../round-logic";

describe("CONCURRENT_CHANGE_REFUSAL_CODES", () => {
  test("equals the codes markStageActive, the entrant re-checks and the rounds POST answer with 409", () => {
    expect([...CONCURRENT_CHANGE_REFUSAL_CODES].sort()).toEqual(
      [
        PARTICIPANTS_CHANGED_DURING_GENERATION_CODE,
        ROUNDS_CHANGED_DURING_GENERATION_CODE,
        TYPE_CHANGED_DURING_GENERATION_CODE,
        // the withdrawn-entrant re-checks (docs/plans/arbiter-flexibility.md, Phase 4)
        ENTRANTS_CHANGED_CODE,
      ].sort(),
    );
  });
});
