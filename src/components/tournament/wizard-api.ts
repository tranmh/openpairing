/** The requests of the create wizard after the tournament exists: groups, stages, who goes where. Through `apiFetch`. */
import { apiFetch } from "@/lib/client/api-fetch";
import { isSystem } from "@/lib/tournament-types";
import { rulesWithIds, stageBody, type StagePlan } from "@/lib/wizard/stage-plan";

/** True: everything is written. The tournament stays either way; the Stages page shows what is there. */
export async function writeStagePlan(tournamentId: string, type: string, plan: StagePlan): Promise<boolean> {
  const base = `/api/tournaments/${tournamentId}`;
  if (plan.groups > 1) {
    const ok = isSystem(type, "SWISS") ? (await apiFetch(`${base}/swiss-groups`, { method: "PUT", body: { count: plan.groups, mode: plan.groupMode } })).ok : await setGroupCount(base, plan.groups);
    if (!ok) return false;
  }
  const ids = new Map<string, string>();
  for (const stage of plan.stages) {
    const created = await apiFetch<{ id: string }>(`${base}/follow-ups`, { method: "POST", body: stageBody(stage) });
    if (!created.ok) return false;
    ids.set(stage.key, created.data.id);
  }
  return plan.rules.length === 0 || (await apiFetch(`${base}/follow-ups`, { method: "PUT", body: { rules: rulesWithIds(plan.rules, ids) } })).ok;
}

/** A round robin: its stage is made with the tournament. */
async function setGroupCount(base: string, groupCount: number): Promise<boolean> {
  const view = await apiFetch<{ groupSetting: { stageId: string; pairingSystem: string } | null }>(`${base}/follow-ups`);
  const setting = view.ok ? view.data.groupSetting : null;
  return setting !== null && (await apiFetch(`${base}/stages/${setting.stageId}`, { method: "PATCH", body: { config: { pairingSystem: setting.pairingSystem, groupCount } } })).ok;
}
