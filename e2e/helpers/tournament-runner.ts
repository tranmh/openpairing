import type {
  TournamentDriver,
  RoundData,
  PairingData,
  ResultEntry,
  TeamPairingData,
  BoardResultEntry,
} from "../drivers/tournament-driver";

type IndividualResultFn = (
  pairings: PairingData[],
  roundNumber: number
) => ResultEntry[];

type TeamResultFn = (
  teamPairings: TeamPairingData[],
  roundNumber: number
) => BoardResultEntry[];

/**
 * Run a complete individual tournament: generate rounds and submit results.
 * Returns all round data.
 */
export async function runTournament(
  driver: TournamentDriver,
  tid: string,
  rounds: number,
  resultFn: IndividualResultFn
): Promise<RoundData[]> {
  const roundsData: RoundData[] = [];

  for (let r = 1; r <= rounds; r++) {
    const round = await driver.generateRound(tid);
    const pairings = round.pairings || [];
    const results = resultFn(pairings, round.roundNumber);
    const completed = await driver.submitResults(
      tid,
      round.roundNumber,
      results
    );
    roundsData.push(completed);
  }

  return roundsData;
}

/**
 * Run a complete team tournament: generate rounds and submit board results.
 */
export async function runTeamTournament(
  driver: TournamentDriver,
  tid: string,
  rounds: number,
  resultFn: TeamResultFn
): Promise<RoundData[]> {
  const roundsData: RoundData[] = [];

  for (let r = 1; r <= rounds; r++) {
    const round = await driver.generateRound(tid);
    const teamPairings = round.teamPairings || [];
    const results = resultFn(teamPairings, round.roundNumber);
    const completed = await driver.submitBoardResults(
      tid,
      round.roundNumber,
      results
    );
    roundsData.push(completed);
  }

  return roundsData;
}

/**
 * Submit results for already-generated rounds (e.g., Round Robin where all rounds
 * are generated at once).
 */
export async function submitResultsForRounds(
  driver: TournamentDriver,
  tid: string,
  roundCount: number,
  resultFn: IndividualResultFn
): Promise<RoundData[]> {
  const roundsData: RoundData[] = [];

  for (let r = 1; r <= roundCount; r++) {
    const round = await driver.getRound(tid, r);
    const pairings = round.pairings || [];
    const results = resultFn(pairings, r);
    const completed = await driver.submitResults(tid, r, results);
    roundsData.push(completed);
  }

  return roundsData;
}

/**
 * Submit board results for already-generated team rounds.
 */
export async function submitBoardResultsForRounds(
  driver: TournamentDriver,
  tid: string,
  roundCount: number,
  resultFn: TeamResultFn
): Promise<RoundData[]> {
  const roundsData: RoundData[] = [];

  for (let r = 1; r <= roundCount; r++) {
    const round = await driver.getRound(tid, r);
    const teamPairings = round.teamPairings || [];
    const results = resultFn(teamPairings, r);
    const completed = await driver.submitBoardResults(tid, r, results);
    roundsData.push(completed);
  }

  return roundsData;
}
