/**
 * Other formats or weights for the encounters of a tournament whose
 * rounds are paired already (docs/plans/match-formats.md): the stored games
 * get their new section, every outcome is judged again. The number of games
 * stays; a round is never reopened by it.
 */
import { Prisma } from "@/generated/prisma/client";
import { logAudit, type Actor } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { db } from "@/lib/db";
import { sectionsTotal, type MatchSection } from "@/lib/match-format/sections";
import { lockRound, lockTournamentRow } from "@/lib/rounds/lock";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { encounterConfigOf, isEncounterRound, type EncounterConfig } from "./config";
import { encounterState, hasEncounterGames, parseEncounterResults, storeEncounterGames } from "./games";

export type EncounterSectionsOutcome =
  | "saved"
  /** Results exist: the arbiter confirms first. */
  | "confirm"
  /** The sections do not have as many games as an encounter. */
  | "count"
  /** A finished encounter would be open again, or end before a game already played. */
  | "played";

/** One stored encounter under other rules; null when it cannot be changed. */
export function rejudgeEncounter(stored: unknown, before: EncounterConfig, after: EncounterConfig) {
  const old = encounterState(stored, before);
  const now = encounterState(stored, after);
  const entered = old.games.findLastIndex((g) => g !== "NOT_PLAYED") + 1;
  // The games up to the decision under the new weights.
  const needed = now.finished ? Array.from(old.games.keys()).find((n) => encounterState(old.games.slice(0, n + 1), after).finished)! + 1 : old.games.length;
  if ((old.finished && !now.finished) || (after.mode === "BEST_OF" && entered > needed)) return null;
  return { result: now.result, encounterResults: storeEncounterGames(parseEncounterResults(stored)!, after.sections) };
}

export async function changeEncounterSections(
  tournamentId: string,
  sections: MatchSection[] | null,
  { confirm, actor }: { confirm: boolean; actor: Actor },
): Promise<EncounterSectionsOutcome> {
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id: tournamentId } });
  const before = encounterConfigOf(tournament);
  if (!before || (sections && sectionsTotal(sections) !== before.games)) return "count";
  const text = sections ? JSON.stringify(sections) : null;
  const after = encounterConfigOf({ ...tournament, encounterSections: text })!;

  const rounds = (
    await db.round.findMany({
      where: { tournamentId, status: { not: "PENDING" } },
      orderBy: { roundNumber: "asc" },
      select: { id: true, roundNumber: true, pairingSystem: true, koRoundIndex: true, stage: { select: { pairingSystem: true } } },
    })
  ).filter((r) => isEncounterRound({ ...r, stagePairingSystem: r.stage?.pairingSystem }, tournament.type, before));
  if (confirm && rounds.length > 0) await createAutoBackup(tournamentId, "RESULT_OVERRIDDEN", rounds[rounds.length - 1].roundNumber);

  return db.$transaction(async (tx) => {
    for (const r of rounds) await lockRound(tx, r.id);
    const rows = (
      await tx.pairing.findMany({
        where: { roundId: { in: rounds.map((r) => r.id) }, encounterResults: { not: Prisma.DbNull } },
        select: { id: true, encounterResults: true },
      })
    ).filter(hasEncounterGames);
    if (rows.length > 0 && !confirm) return "confirm" as const;
    for (const row of rows) {
      const judged = rejudgeEncounter(row.encounterResults, before, after);
      // Thrown, not returned: the rows written before it roll back.
      if (!judged) throw new EncounterPlayedError();
      await tx.pairing.update({ where: { id: row.id }, data: judged });
    }
    await lockTournamentRow(tx, tournamentId);
    await tx.tournament.update({ where: { id: tournamentId }, data: { encounterSections: text } });
    await logAudit(
      {
        tournamentId,
        actor,
        type: "TOURNAMENT_SETTINGS_UPDATED",
        entity: { type: "tournament", id: tournamentId },
        before: { encounterSections: tournament.encounterSections },
        after: { encounterSections: text },
      },
      tx,
    );
    return "saved" as const;
  }, TOURNAMENT_WRITE_TX).catch((err: unknown) => {
    if (err instanceof EncounterPlayedError) return "played" as const;
    throw err;
  });
}

class EncounterPlayedError extends Error {}
