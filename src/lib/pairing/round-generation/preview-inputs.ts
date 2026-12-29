import { db } from "@/lib/db";
import { generationInputsDigest } from "./preview-hash";

type Reader = Pick<
  typeof db,
  | "tournament"
  | "stage"
  | "stageGroup"
  | "stageSlot"
  | "player"
  | "subgroup"
  | "team"
  | "teamMember"
  | "forbiddenPair"
  | "round"
  | "pairing"
  | "teamPairing"
  | "boardPairing"
  | "excludedRound"
>;

/**
 * Every row any round generator reads to make its plan
 * (docs/plans/arbiter-flexibility.md, Phase 5): the tournament and its
 * stages (groups, slots), players, subgroups, teams and rosters, forbidden
 * pairs, every round with its pairings, team matches, boards and exclusions.
 * Read with `findMany` only, in id order, so the digest
 * (`generationInputsDigest`) is the same for the same data.
 *
 * Deliberately wider than any one generator: a change the plan would not
 * notice only makes the preview stale (the arbiter previews again); a change
 * left out could let a stale plan through.
 */
export async function loadGenerationInputs(tournamentId: string, client: Reader = db) {
  const byId = { orderBy: { id: "asc" as const } };
  const inTournament = { where: { tournamentId }, ...byId };
  const inRounds = { where: { round: { tournamentId } }, ...byId };
  return {
    tournament: await client.tournament.findUnique({ where: { id: tournamentId } }),
    stages: await client.stage.findMany(inTournament),
    stageGroups: await client.stageGroup.findMany({ where: { stage: { tournamentId } }, ...byId }),
    stageSlots: await client.stageSlot.findMany({ where: { stage: { tournamentId } }, ...byId }),
    players: await client.player.findMany(inTournament),
    subgroups: await client.subgroup.findMany(inTournament),
    teams: await client.team.findMany(inTournament),
    teamMembers: await client.teamMember.findMany({ where: { team: { tournamentId } }, ...byId }),
    forbiddenPairs: await client.forbiddenPair.findMany(inTournament),
    rounds: await client.round.findMany(inTournament),
    pairings: await client.pairing.findMany(inRounds),
    teamPairings: await client.teamPairing.findMany(inRounds),
    boardPairings: await client.boardPairing.findMany({
      where: { teamPairing: { round: { tournamentId } } },
      ...byId,
    }),
    excludedRounds: await client.excludedRound.findMany(inRounds),
  };
}

/** The digest of the generation inputs as they are now. */
export async function loadGenerationInputsDigest(tournamentId: string, client: Reader = db): Promise<string> {
  return generationInputsDigest(await loadGenerationInputs(tournamentId, client));
}
