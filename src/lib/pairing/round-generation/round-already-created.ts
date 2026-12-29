/**
 * Two generations of the same round at once (two tabs, a double click, two
 * arbiters — final review of docs/plans/arbiter-flexibility.md). Both pass the
 * prelude before either writes, so both plan the same round number. They meet
 * in the round-creating transaction:
 *
 * - a new round: the second insert waits on the unique round number until the
 *   first commits, then fails with a unique violation;
 * - a reused PENDING placeholder (announced byes, a restore): the second waits
 *   on the placeholder's row lock and then finds it PAIRED
 *   (`RoundAlreadyCreatedError`, thrown by the placeholder lock).
 *
 * Either way the second transaction rolls back and the request answers the
 * explained 409 ROUND_ALREADY_CREATED (class ii: reload the round list / open
 * the pairings) instead of a 500 — or, before the placeholder check, a second
 * write over the first round.
 */
import type { NextResponse } from "next/server";
import { isUniqueViolation } from "@/lib/db-errors";
import { blockAnswer } from "./block-answer";
import type { RoundTranslators } from "./context";

/** `tournamentApi` key of the legacy `error`; exported for the i18n key test. */
export const ROUND_ALREADY_CREATED_KEY = "roundAlreadyCreated";

/** A reused PENDING placeholder was turned into a round by a concurrent generation. */
export class RoundAlreadyCreatedError extends Error {
  constructor() {
    super("the round was created by a concurrent generation");
    this.name = "RoundAlreadyCreatedError";
  }
}

/** True for what a round-creating transaction throws when another generation won the race. */
export function isRoundAlreadyCreated(err: unknown): boolean {
  return err instanceof RoundAlreadyCreatedError || isUniqueViolation(err);
}

/** The explained 409: nothing was written, the round exists. */
export function roundAlreadyCreatedAnswer(tournamentId: string, t: RoundTranslators): NextResponse {
  return blockAnswer(
    {
      code: "ROUND_ALREADY_CREATED",
      error: { ns: "tournamentApi", key: ROUND_ALREADY_CREATED_KEY },
    },
    tournamentId,
    t,
  );
}
