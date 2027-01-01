/**
 * One player across the linked stages of an event
 * (docs/plans/live-preview-group-knockout-slips-stats.md, 5): the player's row
 * in each tournament they came through, by the map every transfer keeps
 * (`TournamentFollowUp.entrants`). Reads through `db`.
 */
import { db } from "@/lib/db";
import { isTeamTournament } from "@/lib/tournament-types";
import { loadStageLinks } from "./links";

export interface PlayerStage {
  tournamentId: string;
  playerId: string;
  /** The stage's name; null for a tournament of its own. */
  name: string | null;
}

/** In play order. `publicOnly`: published stages. A player added in one stage by hand is only there. */
export async function loadPlayerStages(tournamentId: string, playerId: string, publicOnly: boolean): Promise<PlayerStage[]> {
  const links = await loadStageLinks(tournamentId);
  if (links.length === 0) return [{ tournamentId, playerId, name: null }];
  const steps = await db.tournamentFollowUp.findMany({
    where: { targetId: { in: links.map((l) => l.id) } },
    select: { sourceId: true, targetId: true, entrants: true, target: { select: { type: true } } },
  });
  const rows = new Map([[tournamentId, playerId]]);
  // Towards the first stage, then onwards from every stage reached.
  for (let at = tournamentId; ; ) {
    const step = steps.find((s) => s.targetId === at);
    const before = step && (await otherRow(step, rows.get(at)!, "source"));
    if (!step || !before) break;
    rows.set(step.sourceId, before);
    at = step.sourceId;
  }
  for (const { id } of links) {
    const row = rows.get(id);
    if (!row) continue;
    for (const step of steps) {
      if (step.sourceId !== id || rows.has(step.targetId)) continue;
      const next = await otherRow(step, row, "target");
      if (next) rows.set(step.targetId, next);
    }
  }
  return links.flatMap((l) => (rows.has(l.id) && (!publicOnly || l.published) ? [{ tournamentId: l.id, playerId: rows.get(l.id)!, name: l.name }] : []));
}

interface Step {
  entrants: unknown;
  target: { type: string };
}

/** The player's row on the other side of a transfer; of a team event the same person in the same team. */
async function otherRow(step: Step, playerId: string, side: "source" | "target"): Promise<string | null> {
  const map = Object.entries(step.entrants as Record<string, string>).map(([source, target]) => (side === "source" ? { from: target, to: source } : { from: source, to: target }));
  const across = (id: string) => map.find((m) => m.from === id)?.to ?? null;
  if (!isTeamTournament(step.target.type)) return across(playerId);
  const PERSON = { id: true, name: true, fideId: true, nationalId: true } as const;
  const me = await db.player.findUnique({ where: { id: playerId }, select: { ...PERSON, teamMember: { select: { teamId: true } } } });
  const team = me?.teamMember && across(me.teamMember.teamId);
  if (!me || !team) return null;
  const members = await db.player.findMany({ where: { teamMember: { teamId: team } }, select: PERSON });
  const found =
    members.find((m) => me.fideId && m.fideId === me.fideId) ??
    members.find((m) => me.nationalId && m.nationalId === me.nationalId) ??
    members.find((m) => m.name === me.name);
  return found?.id ?? null;
}
