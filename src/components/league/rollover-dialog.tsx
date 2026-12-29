"use client";

import { useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { RolloverPlan } from "@/lib/league/rollover";
import { applyRollover, previewRollover, type RolloverRequest } from "./league-api";
import { rolloverFormSchema, type RolloverFormValues } from "@/lib/validations/league";
import {
  planMovements,
  promotionChoices,
  refusalParams,
  relegationTargetRequests,
  substitutionText,
  withPlacement,
  withTieDecision,
} from "./season-logic";
import { RolloverReview } from "./rollover-review";

/**
 * The season rollover (team leagues, Phase 2): the next season's name, then
 * the plan — per division the teams that come up or down, the teams that
 * leave the season — and every refusal explained at once (several can hold:
 * an unfinished division and an undecided zone), with a select for each
 * relegated team whose division has several below it. "Create next season"
 * only for a plan without refusals. League WTO port, phase 6 (SVW WTO § 11):
 * the director's review (`RolloverReview`) — a placement per team, teams
 * coming down from outside the season, the ties to decide, the reprieves —
 * and whether the squad lists are carried; every change previews again.
 */
export function RolloverDialog({ season }: { season: { id: string; name: string; seasonLabel: string | null } }) {
  const t = useTranslations("leagueRollover");
  const tc = useTranslations("common");
  const router = useRouter();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<RolloverPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    control,
    formState: { errors },
  } = useForm<RolloverFormValues>({
    resolver: zodResolver(rolloverFormSchema),
    defaultValues: {
      name: "",
      seasonLabel: "",
      relegationTargets: {},
      declinedPromotions: [],
      carryOfficials: true,
      carrySquads: true,
      declinedReprieves: [],
      relegatedIn: {},
      placements: [],
      tieDecisions: {},
    },
  });
  const targets = useWatch({ control, name: "relegationTargets" }) ?? {};
  const declined = useWatch({ control, name: "declinedPromotions" }) ?? [];
  const placements = useWatch({ control, name: "placements" }) ?? [];
  const relegatedIn = useWatch({ control, name: "relegatedIn" }) ?? {};
  const tieDecisions = useWatch({ control, name: "tieDecisions" }) ?? {};
  const declinedReprieves = useWatch({ control, name: "declinedReprieves" }) ?? [];

  const request = (values: RolloverFormValues): RolloverRequest => ({
    name: values.name.trim() || season.name,
    seasonLabel: (values.seasonLabel ?? "").trim(),
    relegationTargets: values.relegationTargets ?? {},
    declinedPromotions: values.declinedPromotions ?? [],
    carryOfficials: values.carryOfficials !== false,
    carrySquads: values.carrySquads !== false,
    declinedReprieves: values.declinedReprieves ?? [],
    relegatedIn: Object.fromEntries(Object.entries(values.relegatedIn ?? {}).filter(([, n]) => n > 0)),
    placements: values.placements ?? [],
    tieDecisions: values.tieDecisions ?? {},
  });

  async function preview() {
    setBusy(true);
    try {
      const r = await previewRollover(season.id, request(getValues()));
      if (!r.ok) {
        toast.error(r.error || t("previewFailed"));
        return;
      }
      setPlan(r.data.plan);
    } finally {
      setBusy(false);
    }
  }

  async function apply(values: RolloverFormValues) {
    setBusy(true);
    try {
      const r = await applyRollover(season.id, request(values));
      if (!r.ok) {
        if (r.body?.plan) setPlan(r.body.plan);
        toast.error(r.error || t("applyFailed"));
        return;
      }
      toast.success(t("applied"));
      setOpen(false);
      router.push(`/events/${r.data.eventId}/edit`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  function chooseTarget(teamId: string, divisionId: string) {
    setValue("relegationTargets", { ...getValues("relegationTargets"), [teamId]: divisionId });
    void preview();
  }

  function toggleDeclined(teamId: string, waives: boolean) {
    const current = getValues("declinedPromotions") ?? [];
    setValue("declinedPromotions", waives ? [...current, teamId] : current.filter((id) => id !== teamId));
    void preview();
  }

  function place(team: { id: string; proposed: string | null }, value: string) {
    setValue("placements", withPlacement(getValues("placements") ?? [], team, value));
    void preview();
  }

  function setRelegatedIn(divisionId: string, count: number) {
    setValue("relegatedIn", { ...getValues("relegatedIn"), [divisionId]: count });
    void preview();
  }

  function decideTie(divisionId: string, teamId: string) {
    setValue("tieDecisions", withTieDecision(getValues("tieDecisions") ?? {}, divisionId, teamId));
    void preview();
  }

  function toggleReprieve(teamId: string, waives: boolean) {
    const current = getValues("declinedReprieves") ?? [];
    setValue("declinedReprieves", waives ? [...current, teamId] : current.filter((id) => id !== teamId));
    void preview();
  }

  const targetRequests = plan ? relegationTargetRequests(plan.refusals) : [];
  const otherRefusals = plan ? plan.refusals.filter((r) => !targetRequests.includes(r)) : [];

  return (
    <>
      <Button
        type="button"
        variant="outline"
        data-testid="rollover-open"
        onClick={() => {
          setOpen(true);
          void preview();
        }}
      >
        {t("open")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="rollover-dialog" className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription>{t("description")}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm" htmlFor={`${ids}-name`}>
              {t("nextName")}
              <input id={`${ids}-name`} className="bg-input" placeholder={season.name} {...register("name")} />
              {errors.name && <small style={{ color: "var(--bg-err)" }}>{errors.name.message}</small>}
            </label>
            <label className="text-sm" htmlFor={`${ids}-label`}>
              {t("nextLabel")}
              <input id={`${ids}-label`} className="bg-input" placeholder="2027/28" {...register("seasonLabel")} />
              {errors.seasonLabel && <small style={{ color: "var(--bg-err)" }}>{errors.seasonLabel.message}</small>}
            </label>
          </div>

          {plan === null ? (
            <p className="text-sm text-muted-foreground">{t("loading")}</p>
          ) : (
            <div className="space-y-4 text-sm">
              {(otherRefusals.length > 0 || targetRequests.length > 0) && (
                <section role="alert" aria-labelledby={`${ids}-refusals`} className="rounded-md border border-destructive p-3" data-testid="rollover-refusals">
                  <h4 id={`${ids}-refusals`} className="mb-2 font-semibold">
                    {t("refusalsTitle")}
                  </h4>
                  <ul className="list-disc space-y-1 pl-5">
                    {otherRefusals.map((r, i) => (
                      <li key={`${r.code}-${i}`}>{t(`refusal.${r.code}`, refusalParams(r))}</li>
                    ))}
                  </ul>
                  {targetRequests.map((r) => (
                    <label key={r.teamId} className="mt-2 block" htmlFor={`${ids}-target-${r.teamId}`}>
                      {t(`refusal.${r.code}`, refusalParams(r))}
                      <select
                        id={`${ids}-target-${r.teamId}`}
                        className="bg-input"
                        value={targets[r.teamId ?? ""] ?? ""}
                        onChange={(e) => r.teamId && chooseTarget(r.teamId, e.target.value)}
                      >
                        <option value="">{t("chooseTarget")}</option>
                        {(r.choices ?? []).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </section>
              )}

              {(plan.substitutions.length > 0 ||
                plan.notices.length > 0 ||
                plan.extraRelegations.length > 0 ||
                plan.playoffDivisions.length > 0) && (
                <section aria-labelledby={`${ids}-subs`} className="rounded-md border p-3" data-testid="rollover-substitutions">
                  <h4 id={`${ids}-subs`} className="mb-2 font-semibold">
                    {t("substitutionsTitle")}
                  </h4>
                  <ul className="list-disc space-y-1 pl-5">
                    {plan.substitutions.map((sub) => {
                      const text = substitutionText(sub);
                      return (
                        <li key={`${sub.divisionId}-${sub.teamId}`}>
                          {t(text.key, text.params)}
                          {sub.passedOver && sub.passedOver.length > 0 && (
                            <span className="text-muted-foreground"> {t("substitution.passedOver", { teams: sub.passedOver.join(", ") })}</span>
                          )}
                        </li>
                      );
                    })}
                    {plan.extraRelegations.map((x) => (
                      <li key={`extra-${x.teamId}`} data-testid="rollover-extra-relegation">
                        {t("extraRelegation", { team: x.team, division: x.division, rank: x.rank ?? "–", target: x.targetSize })}
                      </li>
                    ))}
                    {plan.notices.map((n, i) => (
                      <li key={`${n.code}-${i}`}>{t(`notice.${n.code}`, n.params)}</li>
                    ))}
                    {plan.playoffDivisions.map((p) => (
                      <li key={`playoff-${p.sourceId}`}>{t("playoffNotCopied", { division: p.name })}</li>
                    ))}
                  </ul>
                </section>
              )}

              <label className="flex items-start gap-2 text-sm" htmlFor={`${ids}-carry-officials`}>
                <input id={`${ids}-carry-officials`} type="checkbox" className="mt-1" disabled={busy} {...register("carryOfficials")} data-testid="rollover-carry-officials" />
                <span>
                  {t("carryOfficials")}
                  <small className="block text-muted-foreground">{t("carryOfficialsHelp")}</small>
                </span>
              </label>

              <label className="flex items-start gap-2 text-sm" htmlFor={`${ids}-carry-squads`}>
                <input id={`${ids}-carry-squads`} type="checkbox" className="mt-1" disabled={busy} {...register("carrySquads")} data-testid="rollover-carry-squads" />
                <span>
                  {t("carrySquads")}
                  <small className="block text-muted-foreground">{t("carrySquadsHelp")}</small>
                </span>
              </label>

              {promotionChoices(plan, declined).length > 0 && (
                <fieldset className="rounded-md border p-3" data-testid="rollover-declines">
                  <legend className="px-1 font-semibold">{t("declineTitle")}</legend>
                  <p className="mb-2 text-xs text-muted-foreground">{t("declineHelp")}</p>
                  <ul className="space-y-1">
                    {promotionChoices(plan, declined).map((c) => (
                      <li key={c.id}>
                        <label className="flex items-center gap-2" htmlFor={`${ids}-decline-${c.id}`}>
                          <input
                            id={`${ids}-decline-${c.id}`}
                            type="checkbox"
                            checked={c.declined}
                            disabled={busy}
                            onChange={(e) => toggleDeclined(c.id, e.target.checked)}
                          />
                          {t("declineTeam", { team: c.name, division: c.division })}
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}

              <RolloverReview
                plan={plan}
                busy={busy}
                placements={placements}
                relegatedIn={relegatedIn}
                tieDecisions={tieDecisions}
                declinedReprieves={declinedReprieves}
                onPlace={place}
                onRelegatedIn={setRelegatedIn}
                onTieDecision={decideTie}
                onReprieve={toggleReprieve}
              />

              <section aria-labelledby={`${ids}-plan`} data-testid="rollover-plan">
                <h4 id={`${ids}-plan`} className="mb-2 font-semibold">
                  {t("planTitle")}
                </h4>
                <ul className="divide-y rounded-md border">
                  {planMovements(plan).map((d) => (
                    <li key={d.sourceId} className="p-3">
                      <div className="font-medium">
                        {d.name} — {t("sizes", { before: d.sizeBefore, after: d.sizeAfter })}
                      </div>
                      <div className="text-xs text-muted-foreground">{t("staying", { count: d.staying })}</div>
                      {d.arriving.length > 0 && (
                        <ul className="mt-1 space-y-0.5">
                          {d.arriving.map((team) => (
                            <li key={team.id}>
                              <span aria-hidden="true">{team.movement === "PROMOTED" ? "▲ " : team.movement === "PLACED" ? "► " : "▼ "}</span>
                              {t(`movement.${team.movement}`, { team: team.name })}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
                {plan.leaving.length > 0 && (
                  <div className="mt-3">
                    <div className="font-medium">{t("leavingTitle")}</div>
                    <ul className="mt-1 space-y-0.5">
                      {plan.leaving.map((team) => (
                        <li key={team.id}>{t(`movement.${team.movement}`, { team: team.name })}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              {tc("cancel")}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void preview()}>
              {t("refresh")}
            </Button>
            <Button
              type="button"
              disabled={busy || plan === null || plan.refusals.length > 0}
              onClick={handleSubmit(apply)}
              data-testid="rollover-apply"
            >
              {t("apply")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
