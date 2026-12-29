import type { Mock } from "vitest";

/**
 * Stage mocking for the POST /rounds route tests.
 *
 * The route resolves the ACTIVE stage before it dispatches (the stage's
 * `pairingSystem` replaced `tournament.type` as the branch key) and stamps
 * `Round.stageId`. Every route test therefore needs a stage — and it must mirror
 * whatever tournament the individual test set up, otherwise the test would be
 * asserting a different tournament format than it configured.
 *
 * `wireStageMirror` derives the stage from the same `tournament.findUnique` mock
 * the route reads, exactly as the Phase-1 backfill derived it: index 0,
 * 'Hauptrunde', system = type 1:1, status SETUP→PENDING / IN_PROGRESS→ACTIVE /
 * COMPLETED→COMPLETED, rounds copied, terminal (transitionRule null).
 */

export interface MockTournamentLike {
  id: string;
  type: string;
  status: string;
  rounds: number;
}

export const MOCK_STAGE_ID = "stage-0";

export function stageRowFor(tournament: MockTournamentLike) {
  return {
    id: MOCK_STAGE_ID,
    tournamentId: tournament.id,
    index: 0,
    name: "Hauptrunde",
    pairingSystem: tournament.type,
    status:
      tournament.status === "SETUP"
        ? "PENDING"
        : tournament.status === "COMPLETED"
          ? "COMPLETED"
          : "ACTIVE",
    rounds: tournament.rounds,
    config: {},
    transitionRule: null,
    isPlayoff: false,
    parentStageId: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

/**
 * Make `db.stage.findMany` return the single backfilled stage of whatever
 * tournament `tournamentFindUnique` currently resolves to (and none when the
 * tournament does not exist, so 404 tests keep working).
 */
export function wireStageMirror(
  stageFindMany: Mock,
  tournamentFindUnique: Mock,
): void {
  stageFindMany.mockImplementation(async () => {
    const tournament = (await tournamentFindUnique({
      where: { id: "t1" },
    })) as MockTournamentLike | null;
    return tournament ? [stageRowFor(tournament)] : [];
  });
}

/**
 * `$queryRaw` for a round-creating transaction mock. The Tournament-row lock
 * (`lockTournamentRow`, taken by `markStageActive`, the generation's
 * Tournament step) answers the type of the tournament the route read — the
 * latest `tournament.findUnique` result — so the "type changed during
 * generation" refusal stays quiet; the predecessor-round re-read that
 * follows it (round 2+) finds the round, so the "rounds changed" refusal
 * stays quiet too; every other raw query (round locks) answers `otherRows`.
 */
export function generationQueryRaw(tournamentFindUnique: Mock, otherRows: unknown[] = []) {
  return async (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
    const sql = strings.join("?");
    if (sql.includes('FROM "Tournament"')) {
      const tournament = (await tournamentFindUnique.mock.results.at(-1)?.value) as { type: string } | null;
      return tournament ? [{ type: tournament.type }] : [];
    }
    if (/^SELECT "id" FROM "Round" WHERE "id" = \?$/.test(sql.trim())) return [{ id: values[0] }];
    return otherRows;
  };
}
