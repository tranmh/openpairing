"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { PlaceRule } from "@/lib/follow-up/rules";
import { isSystem } from "@/lib/tournament-types";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { needsRounds, type StagePlan } from "@/lib/wizard/stage-plan";

/** The summary's schedule: the first stage, then every final with who gets there. Only for more than one table. */
export function WizardFlow({ data, plan, format }: { data: TournamentFormValues; plan: StagePlan; format: ReactNode }) {
  const t = useTranslations("wizard");
  const tt = useTranslations("tournament");
  const tc = useTranslations("common");
  const tType = useTranslations("tournamentType");
  const tTc = useTranslations("timeControlType");
  const grouped = plan.groups > 1;
  if (!grouped && plan.stages.length === 0) return null;

  const places = (r: PlaceRule) => (r.to === null ? t("flow.fromPlace", { from: r.from }) : r.to === r.from ? String(r.from) : `${r.from}–${r.to}`);
  const who = (r: PlaceRule) =>
    r.best ? t("flow.best", { count: r.best, places: places(r) }) : t(grouped ? "flow.placesInGroup" : "flow.places", { places: places(r) });
  const rounds = (type: TournamentFormValues["type"], count: number) => (needsRounds(type) ? `${count} ${tc("rounds")}` : null);
  const line = (parts: (string | null)[]) => parts.filter(Boolean).join(" · ");

  return (
    <section data-testid="wizard-flow" style={{ marginTop: 18 }}>
      <h3 className="bg-h3 acc" style={{ marginBottom: 8 }}>{t("flow.title")}</h3>
      <ol style={{ margin: 0, paddingLeft: 22, display: "grid", gap: 10, listStyle: "decimal" }}>
        <li>
          <strong>{t(plan.stages.length > 0 ? "flow.first" : "flow.only")}</strong>
          <div>{line([tType(data.type), grouped ? t("flow.groups", { count: plan.groups }) : null, rounds(data.type, data.rounds)])}</div>
          <div style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{format}</div>
        </li>
        {plan.stages.map((s) => {
          const rules = plan.rules.filter((r) => r.targetId === s.key);
          return (
            <li key={s.key}>
              <strong>{s.name}</strong>
              <div>{line([tType(s.type), s.doubleElimination && isSystem(s.type, "KNOCKOUT") ? tt("doubleElimination") : null, rounds(s.type, s.rounds), tTc(data.timeControlType)])}</div>
              {rules.length > 0 && <div style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{t("flow.advance", { who: rules.map(who).join("; ") })}</div>}
            </li>
          );
        })}
      </ol>
      {plan.stages.length > 0 && !plan.rules.some((r) => r.to === null && !r.best && r.targetId !== null) && (
        <p style={{ marginTop: 10, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{t("flow.restOut")}</p>
      )}
    </section>
  );
}
