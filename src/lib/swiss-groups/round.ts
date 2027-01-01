/** The groups of a Swiss round: read for the plan, written with the round. */
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { Prisma, Stage, Tournament } from "@/generated/prisma/client";
import type { RoundTranslators } from "@/lib/pairing/round-generation/context";
import type { PairingOutput } from "@/lib/pairing/types";
import { runSwissEngine, type SwissEngineRunResult } from "@/lib/pairing/round-generation/swiss-engine-run";
import { getPlayerRating } from "@/lib/pairing/converter";
import { groupCountFromConfig, groupLetters, replaceStageSlots } from "@/lib/stages/groups";
import { canHaveStageGroups, isSystem, isTeamTournament } from "@/lib/tournament-types";
import { assignSwissGroups, readSwissGroups, swissGroupProblems } from "./assign";

/** Player id → index of the group. Empty: a Swiss of one field. */
export type GroupOf = ReadonlyMap<string, number>;

export interface SwissRoundGroups {
  groupOf: GroupOf;
  /** The stage's roster is written with this round: groups by id, entrants in the order of the starting list. */
  write: { stageId: string; first: boolean; groupIds: string[]; entrants: Record<string, number> } | null;
}

const UNGROUPED: SwissRoundGroups = { groupOf: new Map(), write: null };

/**
 * The groups as the round is paired. Before the stage's first round they
 * follow from the setting and the field; from then on they stay, and a late
 * entrant joins the group of their label, else the smallest one.
 */
export async function loadSwissRoundGroups(
  tournament: Pick<Tournament, "id" | "sortingDisplay">,
  stage: Pick<Stage, "id" | "config" | "pairingSystem"> | null,
  t: Pick<RoundTranslators, "tApi">,
): Promise<{ ok: true; groups: SwissRoundGroups } | { ok: false; response: NextResponse }> {
  const setting = stage && isSystem(stage.pairingSystem, "SWISS") ? readSwissGroups(stage.config) : null;
  if (!stage || !setting) return { ok: true, groups: UNGROUPED };
  const [groups, slots, rounds, field] = await Promise.all([
    db.stageGroup.findMany({ where: { stageId: stage.id }, orderBy: { index: "asc" } }),
    db.stageSlot.findMany({ where: { stageId: stage.id, playerId: { not: null } }, select: { playerId: true, groupId: true } }),
    db.round.count({ where: { stageId: stage.id, status: { not: "PENDING" } } }),
    loadSwissField(tournament),
  ]);
  if (groups.length < 2) return { ok: true, groups: UNGROUPED };
  const groupIds = groups.map((g) => g.id);

  if (rounds === 0) {
    const assigned = assignSwissGroups(field, { ...setting, count: groups.length });
    const problems = swissGroupProblems(assigned, groups.length, 0);
    if (problems.open.length > 0) {
      const names = problems.open.slice(0, 5).map((id) => field.find((p) => p.id === id)!.name);
      return refusedGroups(t.tApi("swissGroupMissing", { count: problems.open.length, names: names.join("; ") }));
    }
    if (problems.tooSmall.length > 0) return refusedGroups(t.tApi("swissGroupTooSmall", { group: groups[problems.tooSmall[0]].label }));
    const entrants = Object.fromEntries(field.map((p) => [p.id, assigned.get(p.id)!]));
    return { ok: true, groups: { groupOf: new Map(Object.entries(entrants)), write: { stageId: stage.id, first: true, groupIds, entrants } } };
  }

  const groupOf = new Map<string, number>();
  for (const s of slots) {
    const index = groups.findIndex((g) => g.id === s.groupId);
    if (index >= 0) groupOf.set(s.playerId!, index);
  }
  const late = field.filter((p) => !groupOf.has(p.id));
  if (late.length === 0) return { ok: true, groups: { groupOf, write: null } };
  const byLabel = assignSwissGroups(late, { count: groups.length, mode: "MANUAL" });
  const active = new Set(field.map((p) => p.id));
  const sizes = groups.map((_, g) => [...groupOf].filter(([id, at]) => at === g && active.has(id)).length);
  const entrants: Record<string, number> = {};
  for (const p of late) {
    const index = (setting.mode === "MANUAL" ? byLabel.get(p.id) : null) ?? sizes.indexOf(Math.min(...sizes));
    sizes[index]++;
    entrants[p.id] = index;
    groupOf.set(p.id, index);
  }
  return { ok: true, groups: { groupOf, write: { stageId: stage.id, first: false, groupIds, entrants } } };
}

/** The same for a round made again: the groups of its stage. */
export async function loadRegenerateGroups(tournament: Pick<Tournament, "id" | "sortingDisplay">, round: { stageId: string | null }, t: Pick<RoundTranslators, "tApi">) {
  return loadSwissRoundGroups(tournament, round.stageId ? await db.stage.findUnique({ where: { id: round.stageId } }) : null, t);
}

const refusedGroups = (error: string) => ({ ok: false as const, response: NextResponse.json({ code: "SWISS_GROUPS_INCOMPLETE", error }, { status: 400 }) });

/** In the transaction that writes the round. */
export async function writeSwissRoundGroups(tx: Prisma.TransactionClient, write: SwissRoundGroups["write"]): Promise<void> {
  if (!write) return;
  const entrants = Object.entries(write.entrants);
  if (write.first) {
    await replaceStageSlots(tx, write.stageId, entrants.map(([id]) => id), false);
    for (const [index, groupId] of write.groupIds.entries()) {
      await tx.stageSlot.updateMany({ where: { stageId: write.stageId, playerId: { in: entrants.filter(([, g]) => g === index).map(([id]) => id) } }, data: { groupId } });
    }
    return;
  }
  const last = await tx.stageSlot.aggregate({ where: { stageId: write.stageId }, _max: { seed: true } });
  const there = new Map((await tx.stageSlot.findMany({ where: { stageId: write.stageId, playerId: { in: entrants.map(([id]) => id) } }, select: { id: true, playerId: true } })).map((s) => [s.playerId, s.id]));
  let seed = last._max.seed ?? 0;
  for (const [playerId, index] of entrants) {
    const groupId = write.groupIds[index];
    const id = there.get(playerId);
    if (id) await tx.stageSlot.update({ where: { id }, data: { groupId } });
    else await tx.stageSlot.create({ data: { stageId: write.stageId, playerId, groupId, seed: ++seed } });
  }
}

/** One engine run per group, one after the other; without groups the one run as always. */
export async function runSwissEngineInGroups(args: Parameters<typeof runSwissEngine>[0], groupOf: GroupOf): Promise<SwissEngineRunResult> {
  if (groupOf.size === 0) return runSwissEngine(args);
  const output: PairingOutput = { pairings: [], byes: [] };
  for (const group of [...new Set(groupOf.values())].sort((a, b) => a - b)) {
    const here = (id: string) => groupOf.get(id) === group;
    const pairable = [...args.pairablePlayerIds].filter(here);
    if (pairable.length === 0) continue;
    if (pairable.length === 1) {
      output.byes.push({ player: pairable[0] });
      continue;
    }
    const run = await runSwissEngine({
      ...args,
      allPlayers: args.allPlayers.filter((p) => here(p.id)),
      pairablePlayerIds: new Set(pairable),
      completedRounds: args.completedRounds.map((r) => ({
        ...r,
        // A game across the groups was made by hand: no part of a group's own history.
        pairings: r.pairings.filter((p) => here(p.whitePlayerId) && (p.blackPlayerId === null || here(p.blackPlayerId))),
      })),
      forbiddenPairs: args.forbiddenPairs.filter((f) => here(f.player1Id) && here(f.player2Id)),
    });
    if (!run.ok) return run;
    output.pairings.push(...run.output.pairings);
    output.byes.push(...run.output.byes);
  }
  return { ok: true, output };
}

/** The boards of group A before those of B; inside a group by score as always. */
export function scoreInGroups(scoreOf: (id: string) => number, groupOf: GroupOf): (id: string) => number {
  if (groupOf.size === 0) return scoreOf;
  return (id) => scoreOf(id) - (groupOf.get(id) ?? 0) * 10_000;
}

/** The groups on show in the pairings: their letters, and who is in which. */
export interface GroupLetters {
  groups: string[];
  of: Record<string, string>;
}

/**
 * Null: the tournament has one stage without groups, or several stages (a
 * pipeline names its groups per stage). Before the first Swiss round the
 * groups are those the setting gives the field as it is now.
 */
export async function loadGroupLetters(tournament: Pick<Tournament, "id" | "type" | "sortingDisplay">): Promise<GroupLetters | null> {
  if (!canHaveStageGroups(tournament.type) || isTeamTournament(tournament.type)) return null;
  const stages = await db.stage.findMany({ where: { tournamentId: tournament.id }, select: { id: true, config: true, _count: { select: { roundsList: { where: { status: { not: "PENDING" } } } } } } });
  const count = stages.length === 1 ? groupCountFromConfig(stages[0].config) : 0;
  if (count < 2) return null;
  const groups = Array.from({ length: count }, (_, i) => groupLetters(i));
  const setting = isSystem(tournament.type, "SWISS") ? readSwissGroups(stages[0].config) : null;
  if (setting && stages[0]._count.roundsList === 0) {
    const assigned = assignSwissGroups(await loadSwissField(tournament), setting);
    return { groups, of: Object.fromEntries([...assigned].flatMap(([id, g]) => (g === null ? [] : [[id, groups[g]]]))) };
  }
  const slots = await db.stageSlot.findMany({ where: { stageId: stages[0].id, playerId: { not: null }, groupId: { not: null } }, select: { playerId: true, group: { select: { index: true } } } });
  return { groups, of: Object.fromEntries(slots.map((s) => [s.playerId!, groupLetters(s.group!.index)])) };
}

/** The active players in the order of the starting list, with the rating the tournament goes by. */
export async function loadSwissField(tournament: Pick<Tournament, "id" | "sortingDisplay">) {
  const players = await db.player.findMany({
    where: { tournamentId: tournament.id, active: true },
    orderBy: { startingRank: "asc" },
    select: { id: true, name: true, ratingNational: true, ratingInternational: true, group: true },
  });
  return players.map((p) => ({ id: p.id, name: p.name, rating: getPlayerRating(p.ratingNational, p.ratingInternational, tournament.sortingDisplay), group: p.group }));
}
