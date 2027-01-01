"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { apiFetch, type ApiResult } from "@/lib/client/api-fetch";
import { assignByRules, checkRules, type Assignment, type PlaceRule } from "@/lib/follow-up/rules";
import type { FollowUpView } from "@/lib/follow-up/load";
import { compareGroups, drawLots, type GroupComparison } from "@/lib/follow-up/compare";
import { AddStageForm } from "./add-stage-form";
import { GroupComparisonTable } from "./group-comparison";
import { GroupCount } from "./group-count";
import { RulesEditor } from "./rules-editor";
import { StageList } from "./stage-list";
import { SwissGroups } from "./swiss-groups";
import { TransferPreview } from "./transfer-preview";

/**
 * The "Stages" page of a tournament (docs/plans/follow-up-stages-and-wam-groups.md):
 * groups, further stages, who goes where, and the preview that puts the
 * players there. Who goes where follows from the rules, except for the
 * entrants moved by hand (`moves`) and, after a transfer, the ones already there.
 */
export function StagesPanel({ tournamentId, view }: { tournamentId: string; view: FollowUpView }) {
  const t = useTranslations("followUp");
  const tc = useTranslations("common");
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const [draft, setDraft] = useState<PlaceRule[] | null>(null);
  const [moves, setMoves] = useState<Record<string, Assignment | null>>({});
  const [byRules, setByRules] = useState(!view.finals.some((f) => f.filledAt));

  const base = `/api/tournaments/${tournamentId}/follow-ups`;
  const targetIds = view.finals.map((f) => f.id);
  const rules = (draft ?? view.rules).filter((r) => r.targetId === null || targetIds.includes(r.targetId));
  const problems = view.finals.length > 0 ? checkRules(rules, view.places, targetIds) : [];

  const started = new Set(view.finals.filter((f) => f.started).map((f) => f.id));
  const assigned = useMemo(() => {
    const open = new Set(view.finals.filter((f) => !f.started).map((f) => f.id));
    const ruled = assignByRules(view.entrants, rules, targetIds);
    const result = new Map<string, Assignment>();
    for (const e of view.entrants) {
      const there = view.transferred[e.id] ?? null;
      if (there && !open.has(there.targetId)) {
        result.set(e.id, there);
        continue;
      }
      const way = e.id in moves ? moves[e.id] : byRules ? (ruled.get(e.id) ?? null) : there;
      if (way && open.has(way.targetId)) result.set(e.id, way);
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `rules` and `targetIds` are derived from these
  }, [view, draft, moves, byRules]);

  const comparisons = compareGroups(view.entrants, rules, targetIds);
  /** Level at the cut, and the director has not decided about every one of them. */
  const openLots = (c: GroupComparison) => byRules && c.rows.some((r) => r.tied && !(r.id in moves));
  /** Draws lots among the level ones; who loses goes where the next rule says. */
  function draw(c: GroupComparison) {
    const winners = drawLots(c);
    const others = assignByRules(view.entrants, rules.map((r, i) => (i === c.rule ? { ...r, best: null, from: 501, to: 501 } : r)), targetIds);
    const rule = rules[c.rule];
    setMoves((before) => ({
      ...before,
      ...Object.fromEntries(
        c.rows.filter((r) => r.tied).map((r) => [r.id, winners.has(r.id) ? (rule.targetId ? { targetId: rule.targetId, bracket: rule.bracket ?? null } : null) : (others.get(r.id) ?? null)]),
      ),
    }));
  }

  /** One request; its refusal as a toast. True: done and the page is read again. */
  async function send(request: () => Promise<ApiResult<unknown>>): Promise<boolean> {
    setWorking(true);
    try {
      const res = await request();
      if (!res.ok) {
        toast.error(res.error || tc("actionFailed"));
        return false;
      }
      router.refresh();
      return true;
    } catch {
      toast.error(tc("actionFailed"));
      return false;
    } finally {
      setWorking(false);
    }
  }

  const saveRules = () => apiFetch(base, { method: "PUT", body: { rules } });

  async function transfer() {
    const done = await send(async () => {
      if (draft) {
        const saved = await saveRules();
        if (!saved.ok) return saved;
      }
      return apiFetch(`${base}/transfer`, {
        method: "POST",
        body: { assignments: [...assigned].map(([id, a]) => ({ id, targetId: a.targetId, bracket: a.bracket })) },
      });
    });
    if (!done) return;
    setDraft(null);
    setMoves({});
    setByRules(false);
    toast.success(t("transferred"));
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <p style={{ margin: 0, maxWidth: 720 }}>{t("intro")}</p>
      {view.groupSetting?.swiss && (
        <SwissGroups
          key={`${view.groupSetting.count}/${view.groupSetting.swiss.mode}`}
          setting={{ ...view.groupSetting, swiss: view.groupSetting.swiss }}
          working={working}
          onSave={(body) => send(() => apiFetch(`/api/tournaments/${tournamentId}/swiss-groups`, { method: "PUT", body }))}
        />
      )}
      {view.groupSetting && !view.groupSetting.swiss && (
        <GroupCount
          setting={view.groupSetting}
          working={working}
          onSave={(groupCount) =>
            send(() =>
              apiFetch(`/api/tournaments/${tournamentId}/stages/${view.groupSetting!.stageId}`, {
                method: "PATCH",
                body: { config: { pairingSystem: view.groupSetting!.pairingSystem, ...(groupCount > 1 ? { groupCount } : {}) } },
              }),
            )
          }
        />
      )}
      <StageList finals={view.finals} working={working} onDelete={(f) => send(() => apiFetch(`/api/tournaments/${f.id}?confirmSlug=${encodeURIComponent(f.slug)}`, { method: "DELETE" }))}>
        <AddStageForm team={view.team} working={working} onAdd={(body) => send(() => apiFetch(base, { method: "POST", body }))} />
      </StageList>
      {view.finals.length > 0 && (
        <>
          <RulesEditor
            rules={rules}
            finals={view.finals}
            places={view.places}
            grouped={view.groups.length > 1 || (view.groupSetting?.count ?? 1) > 1}
            problems={problems}
            dirty={draft !== null}
            working={working}
            onChange={(next) => {
              setDraft(next);
              setByRules(true);
            }}
            onSave={async () => {
              if (await send(saveRules)) setDraft(null);
            }}
          />
          {comparisons.map((c) => (
            <GroupComparisonTable
              key={c.rule}
              comparison={c}
              groups={view.groups}
              target={view.finals.find((f) => f.id === c.targetId)?.name ?? null}
              provisional={!view.finished}
              open={openLots(c)}
              onDraw={byRules && view.finished ? () => draw(c) : undefined}
            />
          ))}
          <TransferPreview
            view={view}
            assigned={assigned}
            moved={new Set(Object.keys(moves))}
            started={started}
            blocked={!view.finished || working || (byRules && (problems.length > 0 || comparisons.some(openLots)))}
            working={working}
            onMove={(id, way) => setMoves((before) => ({ ...before, [id]: way }))}
            onReset={() => {
              setMoves({});
              setByRules(true);
            }}
            onTransfer={() => void transfer()}
          />
        </>
      )}
    </div>
  );
}
