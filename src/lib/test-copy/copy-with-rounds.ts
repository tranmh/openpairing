/**
 * The rows of a test copy with rounds (docs/plans/arbiter-flexibility.md,
 * Phase 6): players, subgroups, teams, rosters and point deductions, the stage pipeline with
 * its groups and slots, every round with its games, team matches and boards,
 * and the announced byes — column by column as `copy-fields.ts` decides.
 *
 * `loadCopySource` reads the original in one REPEATABLE READ snapshot (no
 * lock: copying must never hold up result entry in the real tournament);
 * `writeCopyRows` is the `tx` writer the copy route calls inside its
 * transaction, after it created the new Tournament row. No audit, no backup.
 */
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import {
  BOARD_PAIRING_FIELDS,
  MATCH_LINEUP_FIELDS,
  EXCLUDED_ROUND_FIELDS,
  PAIRING_FIELDS,
  PLAYER_FIELDS,
  ROUND_FIELDS,
  STAGE_FIELDS,
  STAGE_GROUP_FIELDS,
  STAGE_SLOT_FIELDS,
  SUBGROUP_FIELDS,
  TEAM_FIELDS,
  TEAM_MEMBER_FIELDS,
  TEAM_PAIRING_FIELDS,
  TEAM_PENALTY_FIELDS,
  copyRowData,
  type IdMaps,
  type IdSpace,
} from "./copy-fields";

type Tx = Prisma.TransactionClient;

const SOURCE_INCLUDE = {
  subgroups: { orderBy: { createdAt: "asc" } },
  players: { orderBy: [{ startingRank: "asc" }, { createdAt: "asc" }], omit: { wamRatingBoost: false } },
  teams: {
    orderBy: { startingRank: "asc" },
    // The squad snapshot (left out of whole-row reads, src/lib/db.ts) is copied.
    omit: { squadSnapshot: false },
    include: { members: true, penalties: { orderBy: [{ decidedOn: "asc" }, { createdAt: "asc" }, { id: "asc" }] } },
  },
  stages: {
    orderBy: { index: "asc" },
    include: { groups: { orderBy: { index: "asc" } }, slots: { orderBy: { seed: "asc" } } },
  },
  roundsList: {
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: { orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }] },
      teamPairings: {
        orderBy: TEAM_MATCH_ORDER,
        include: { boardPairings: { orderBy: { boardNumber: "asc" } }, lineups: { orderBy: { side: "asc" } } },
      },
      excludedRounds: true,
    },
  },
} as const satisfies Prisma.TournamentInclude;

export type CopySource = Prisma.TournamentGetPayload<{ include: typeof SOURCE_INCLUDE }>;

/** The original, every row a copy with rounds writes, read as one snapshot. */
export async function loadCopySource(tournamentId: string): Promise<CopySource | null> {
  return db.$transaction(
    (tx) => tx.tournament.findUnique({ where: { id: tournamentId }, include: SOURCE_INCLUDE }),
    { isolationLevel: "RepeatableRead" },
  );
}

function emptyMaps(tournament: [string, string]): Record<IdSpace, Map<string, string>> {
  return {
    tournament: new Map([tournament]),
    player: new Map(),
    team: new Map(),
    subgroup: new Map(),
    stage: new Map(),
    stageGroup: new Map(),
    round: new Map(),
    teamPairing: new Map(),
  };
}

type Data = Record<string, unknown>;

/**
 * Writes every row of `source` below the already created tournament
 * `copyId`. Returns the id maps (the route remaps forbidden pairs and the
 * round-robin host with them).
 */
export async function writeCopyRows(tx: Tx, source: CopySource, copyId: string): Promise<IdMaps> {
  const maps = emptyMaps([source.id, copyId]);

  for (const sg of source.subgroups) {
    const row = await tx.subgroup.create({ data: copyRowData(sg, SUBGROUP_FIELDS, maps) as Prisma.SubgroupUncheckedCreateInput });
    maps.subgroup.set(sg.id, row.id);
  }

  for (const p of source.players) {
    const row = await tx.player.create({ data: copyRowData(p, PLAYER_FIELDS, maps) as Prisma.PlayerUncheckedCreateInput });
    maps.player.set(p.id, row.id);
  }

  for (const team of source.teams) {
    const row = await tx.team.create({ data: copyRowData(team, TEAM_FIELDS, maps) as Prisma.TeamUncheckedCreateInput });
    maps.team.set(team.id, row.id);
  }
  const members = source.teams.flatMap((t) => t.members);
  if (members.length > 0) {
    await tx.teamMember.createMany({
      data: members.map((m) => copyRowData(m, TEAM_MEMBER_FIELDS, maps)) as Prisma.TeamMemberCreateManyInput[],
    });
  }
  // The point deductions (team leagues Phase 2b, review finding 14): the copy's table ranks like the original's.
  const penalties = source.teams.flatMap((t) => t.penalties);
  if (penalties.length > 0) {
    await tx.teamPenalty.createMany({
      data: penalties.map((p) => copyRowData(p, TEAM_PENALTY_FIELDS, maps)) as Prisma.TeamPenaltyCreateManyInput[],
    });
  }

  // Stages first (all of them, playoff mini-stages included), then their
  // parents (a playoff may point at a later index), groups, slots.
  for (const stage of source.stages) {
    const row = await tx.stage.create({
      data: copyRowData(stage, STAGE_FIELDS, maps, ["parentStageId"]) as Prisma.StageUncheckedCreateInput,
    });
    maps.stage.set(stage.id, row.id);
  }
  for (const stage of source.stages) {
    if (stage.parentStageId) {
      await tx.stage.update({
        where: { id: maps.stage.get(stage.id)! },
        data: copyRowData({ parentStageId: stage.parentStageId }, { parentStageId: STAGE_FIELDS.parentStageId }, maps),
      });
    }
    for (const group of stage.groups) {
      const row = await tx.stageGroup.create({
        data: copyRowData(group, STAGE_GROUP_FIELDS, maps) as Prisma.StageGroupUncheckedCreateInput,
      });
      maps.stageGroup.set(group.id, row.id);
    }
  }
  const slots = source.stages.flatMap((s) => s.slots);
  if (slots.length > 0) {
    await tx.stageSlot.createMany({
      data: slots.map((s) => copyRowData(s, STAGE_SLOT_FIELDS, maps)) as Prisma.StageSlotCreateManyInput[],
    });
  }

  for (const round of source.roundsList) {
    const newRound = await tx.round.create({
      data: copyRowData(round, ROUND_FIELDS, maps) as Prisma.RoundUncheckedCreateInput,
    });
    maps.round.set(round.id, newRound.id);
    if (round.pairings.length > 0) {
      await tx.pairing.createMany({
        data: round.pairings.map((p) => copyRowData(p, PAIRING_FIELDS, maps)) as Prisma.PairingCreateManyInput[],
      });
    }
    const boards: Data[] = [];
    const lineups: Data[] = [];
    for (const tp of round.teamPairings) {
      const row = await tx.teamPairing.create({
        data: copyRowData(tp, TEAM_PAIRING_FIELDS, maps) as Prisma.TeamPairingUncheckedCreateInput,
      });
      maps.teamPairing.set(tp.id, row.id);
      for (const bp of tp.boardPairings) boards.push(copyRowData(bp, BOARD_PAIRING_FIELDS, maps));
      for (const l of tp.lineups) lineups.push(copyRowData(l, MATCH_LINEUP_FIELDS, maps));
    }
    if (boards.length > 0) {
      await tx.boardPairing.createMany({ data: boards as Prisma.BoardPairingCreateManyInput[] });
    }
    if (lineups.length > 0) {
      await tx.matchLineup.createMany({ data: lineups as Prisma.MatchLineupCreateManyInput[] });
    }
    if (round.excludedRounds.length > 0) {
      await tx.excludedRound.createMany({
        data: round.excludedRounds.map((e) =>
          copyRowData(e, EXCLUDED_ROUND_FIELDS, maps),
        ) as Prisma.ExcludedRoundCreateManyInput[],
      });
    }
  }

  return maps;
}
