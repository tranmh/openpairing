"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import type { RolloverPlan, RolloverPlacementInput } from "@/lib/league/rollover";
import { PLACEMENT_OUT, placementRows, refusalParams, reprieveChoices, reprieveText, tieDecisionRequests } from "./season-logic";

/**
 * The director's review of a rollover plan (league WTO port, phase 6; SVW
 * WTO § 11): per division of the next season its size against its target,
 * its relegation count and the teams coming down from outside the season
 * (§ 11 (1), (2)); a placement select per team (each division of the new
 * season, or "does not enter"); the shared places to decide (ZONE_UNDECIDED)
 * and the teams a reduction keeps up that may waive staying (§ 11 (4) S. 3).
 * Every change asks for a new preview (the parent's handlers).
 */
export function RolloverReview({
  plan,
  busy,
  placements,
  relegatedIn,
  tieDecisions,
  declinedReprieves,
  onPlace,
  onRelegatedIn,
  onTieDecision,
  onReprieve,
}: {
  plan: RolloverPlan;
  busy: boolean;
  placements: readonly RolloverPlacementInput[];
  relegatedIn: Readonly<Record<string, number>>;
  tieDecisions: Readonly<Record<string, readonly string[]>>;
  declinedReprieves: readonly string[];
  onPlace: (team: { id: string; proposed: string | null }, value: string) => void;
  onRelegatedIn: (divisionId: string, count: number) => void;
  onTieDecision: (divisionId: string, teamId: string) => void;
  onReprieve: (teamId: string, waives: boolean) => void;
}) {
  const t = useTranslations("leagueRollover");
  const ids = useId();
  const rows = placementRows(plan);
  const placed = new Set(placements.map((p) => p.teamId));
  const divisionOptions = rows.divisions.map((d) => ({ id: d.sourceId, name: d.name }));
  const ties = tieDecisionRequests(plan.refusals);
  const reprieves = reprieveChoices(plan, declinedReprieves);

  const placementSelect = (team: (typeof rows.divisions)[number]["teams"][number]) => (
    <select
      id={`${ids}-place-${team.id}`}
      aria-label={t("placementFor", { team: team.name })}
      className="bg-input"
      disabled={busy}
      value={team.current ?? PLACEMENT_OUT}
      onChange={(e) => onPlace({ id: team.id, proposed: team.proposed }, e.target.value)}
      data-testid={`rollover-place-${team.id}`}
    >
      {divisionOptions.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
      <option value={PLACEMENT_OUT}>{t("notEntering")}</option>
    </select>
  );

  const teamLine = (team: (typeof rows.divisions)[number]["teams"][number]) => (
    <li key={team.id} className="flex flex-wrap items-center justify-between gap-2">
      <span>
        {team.name}
        {team.withdrawn && <span className="text-muted-foreground"> · {t("withdrawnMark")}</span>}
        {placed.has(team.id) && <span className="text-muted-foreground"> · {t("placedMark")}</span>}
      </span>
      {placementSelect(team)}
    </li>
  );

  return (
    <div className="space-y-4">
      {ties.length > 0 && (
        <fieldset className="rounded-md border p-3" data-testid="rollover-ties">
          <legend className="px-1 font-semibold">{t("tieTitle")}</legend>
          <p className="mb-2 text-xs text-muted-foreground">{t("tieHelp")}</p>
          {ties.map((r) => {
            const decided = tieDecisions[r.divisionId!] ?? [];
            const open = (r.choices ?? []).filter((c) => !decided.includes(c.id));
            return (
              <label key={r.divisionId} className="mt-2 block" htmlFor={`${ids}-tie-${r.divisionId}`}>
                {t("tieChoose", refusalParams(r))}
                <select
                  id={`${ids}-tie-${r.divisionId}`}
                  className="bg-input"
                  disabled={busy}
                  value=""
                  onChange={(e) => e.target.value && onTieDecision(r.divisionId!, e.target.value)}
                >
                  <option value="">{t("tieAhead")}</option>
                  {open.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        </fieldset>
      )}

      {reprieves.length > 0 && (
        <fieldset className="rounded-md border p-3" data-testid="rollover-reprieves">
          <legend className="px-1 font-semibold">{t("reprieveTitle")}</legend>
          <ul className="mb-2 list-disc space-y-1 pl-5">
            {plan.reprieves.map((r, i) => {
              const text = reprieveText(r);
              return <li key={`${r.byTeamId}-${i}`}>{t(text.key, text.params)}</li>;
            })}
          </ul>
          <p className="mb-2 text-xs text-muted-foreground">{t("reprieveHelp")}</p>
          <ul className="space-y-1">
            {reprieves.map((c) => (
              <li key={c.id}>
                <label className="flex items-center gap-2" htmlFor={`${ids}-reprieve-${c.id}`}>
                  <input
                    id={`${ids}-reprieve-${c.id}`}
                    type="checkbox"
                    checked={c.declined}
                    disabled={busy}
                    onChange={(e) => onReprieve(c.id, e.target.checked)}
                  />
                  {t("reprieveTeam", { team: c.name, division: c.division })}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}

      <section aria-labelledby={`${ids}-review`} data-testid="rollover-review">
        <h4 id={`${ids}-review`} className="mb-1 font-semibold">
          {t("reviewTitle")}
        </h4>
        <p className="mb-2 text-xs text-muted-foreground">{t("reviewHelp")}</p>
        <ul className="divide-y rounded-md border">
          {rows.divisions.map((d) => (
            <li key={d.sourceId} className="space-y-2 p-3" data-testid={`rollover-division-${d.sourceId}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">{d.name}</span>
                <span
                  className={d.sizeState === "ok" ? "text-muted-foreground" : "font-medium"}
                  data-testid={`rollover-size-${d.sourceId}`}
                  data-size-state={d.sizeState}
                >
                  {d.targetSize !== null
                    ? t("sizeTarget", { size: d.sizeAfter, target: d.targetSize })
                    : t("sizes", { before: d.sizeBefore, after: d.sizeAfter })}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>{t("relegationCount", { count: d.relegationCount, nominal: d.relegationNominal })}</span>
                <label className="flex items-center gap-1" htmlFor={`${ids}-in-${d.sourceId}`}>
                  {t("relegatedIn")}
                  <input
                    id={`${ids}-in-${d.sourceId}`}
                    type="number"
                    min={0}
                    max={50}
                    className="bg-input w-16"
                    disabled={busy}
                    value={relegatedIn[d.sourceId] ?? 0}
                    onChange={(e) => onRelegatedIn(d.sourceId, Math.max(0, Math.min(50, Math.trunc(Number(e.target.value) || 0))))}
                    data-testid={`rollover-relegated-in-${d.sourceId}`}
                  />
                </label>
              </div>
              <ul className="space-y-1">{d.teams.map(teamLine)}</ul>
            </li>
          ))}
        </ul>
        {rows.leaving.length > 0 && (
          <div className="mt-3">
            <div className="font-medium">{t("leavingTitle")}</div>
            <ul className="mt-1 space-y-1">{rows.leaving.map(teamLine)}</ul>
          </div>
        )}
      </section>
    </div>
  );
}
