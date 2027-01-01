"use client";

import { useTranslations } from "next-intl";
import { RulesEditor } from "@/components/follow-up/rules-editor";
import { nextRule } from "@/lib/follow-up/preview";
import type { FinalView } from "@/lib/follow-up/load";
import { checkRules } from "@/lib/follow-up/rules";
import { isSystem, isTeamTournament } from "@/lib/tournament-types";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { MAX_GROUPS, needsRounds, offersGroups, planPlaces, type StagePlan, type WizardStage } from "@/lib/wizard/stage-plan";
import { help } from "./field-helpers";
import { TOURNAMENT_TYPES } from "./wizard-steps";

const DOUBLE = "KNOCKOUT_DOUBLE";

/** The groups of the first stage, the finals after it and who goes where. Closed until the arbiter wants more than one table. */
export function WizardStagesSection({
  values,
  plan,
  expected,
  onChange,
}: {
  values: Pick<TournamentFormValues, "type" | "rrMode">;
  plan: StagePlan;
  expected: number | null;
  onChange: (plan: StagePlan) => void;
}) {
  const { type } = values;
  const t = useTranslations("wizard");
  const tf = useTranslations("followUp");
  const tc = useTranslations("common");
  const tt = useTranslations("tournament");
  const tType = useTranslations("tournamentType");
  const team = isTeamTournament(type);
  const options = [
    ...TOURNAMENT_TYPES.filter((o) => isTeamTournament(o) === team).map((o) => ({ value: o as string, label: tType(o) })),
    ...(team ? [] : [{ value: DOUBLE, label: `${tType("KNOCKOUT")} · ${tt("doubleElimination")}` }]),
  ];
  const places = planPlaces(plan, expected);

  function addStage() {
    const number = Math.max(0, ...plan.stages.map((s) => Number(s.key.slice(1)))) + 1;
    const stage: WizardStage = {
      key: `s${number}`,
      name: t("stages.defaultName", { letter: String.fromCharCode(65 + (plan.stages.length % 26)) }),
      type: team ? "KNOCKOUT_TEAM" : "KNOCKOUT",
      doubleElimination: false,
      rounds: 5,
    };
    const stages = [...plan.stages, stage];
    const { from } = nextRule(plan.rules, 500, [stage.key]);
    // The first places without a stage: the next eight, in groups the next two of each.
    onChange({ ...plan, stages, rules: [...plan.rules, { from, to: from + (plan.groups > 1 ? 1 : 7), targetId: stage.key, bracket: null }] });
  }
  const patch = (key: string, change: Partial<WizardStage>) => onChange({ ...plan, stages: plan.stages.map((s) => (s.key === key ? { ...s, ...change } : s)) });
  const remove = (key: string) => onChange({ ...plan, stages: plan.stages.filter((s) => s.key !== key), rules: plan.rules.filter((r) => r.targetId !== key) });

  return (
    <details open={plan.groups !== 1 || plan.stages.length > 0 || undefined} style={{ paddingTop: 14, borderTop: "1px solid var(--bg-rule)" }} data-testid="wizard-stages">
      <summary style={{ cursor: "pointer", fontWeight: 600, marginBottom: 6 }}>{t("stages.title")}</summary>
      <p style={{ marginBottom: 12 }}>{help(t("stages.hint"))}</p>
      {offersGroups(values) && (
        <div className="bg-field" style={{ marginBottom: 14 }}>
          <label htmlFor="wizard-groups" className="bg-label">{t("stages.groups")}</label>
          <input
            id="wizard-groups"
            type="number"
            min={1}
            max={MAX_GROUPS}
            className="bg-input"
            style={{ maxWidth: 160 }}
            value={plan.groups || ""}
            onChange={(e) => onChange({ ...plan, groups: e.target.valueAsNumber || 0 })}
          />
        </div>
      )}
      {offersGroups(values) && isSystem(type, "SWISS") && plan.groups > 1 && (
        <div className="bg-field" style={{ marginBottom: 14 }}>
          <label htmlFor="wizard-group-mode" className="bg-label">{tf("groupMode")}</label>
          <select
            id="wizard-group-mode"
            className="bg-select"
            style={{ maxWidth: 360 }}
            value={plan.groupMode}
            onChange={(e) => onChange({ ...plan, groupMode: e.target.value as StagePlan["groupMode"] })}
          >
            {(["MIXED", "STRENGTH"] as const).map((m) => (
              <option key={m} value={m}>{tf(`groupModes.${m}`)}</option>
            ))}
          </select>
        </div>
      )}
      {plan.stages.map((s) => (
        <div key={s.key} data-testid="wizard-stage" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end", marginBottom: 12 }}>
          <label style={{ flex: "1 1 160px" }}>
            <span className="bg-label">{tc("name")}</span>
            <input className="bg-input" maxLength={80} value={s.name} onChange={(e) => patch(s.key, { name: e.target.value })} />
          </label>
          <label style={{ flex: "1 1 200px" }}>
            <span className="bg-label">{tt("tournamentType")}</span>
            <select
              className="bg-select"
              value={s.doubleElimination ? DOUBLE : s.type}
              onChange={(e) => patch(s.key, e.target.value === DOUBLE ? { type: "KNOCKOUT", doubleElimination: true } : { type: e.target.value as WizardStage["type"], doubleElimination: false })}
            >
              {options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
          {needsRounds(s.type) && (
            <label style={{ width: 90 }}>
              <span className="bg-label">{tc("rounds")}</span>
              <input type="number" className="bg-input" min={1} max={99} value={s.rounds || ""} onChange={(e) => patch(s.key, { rounds: e.target.valueAsNumber || 0 })} />
            </label>
          )}
          <button type="button" className="bg-btn ghost sm" aria-label={t("stages.remove", { name: s.name })} onClick={() => remove(s.key)}>
            {tc("delete")}
          </button>
        </div>
      ))}
      <button type="button" className="bg-btn ghost sm" onClick={addStage} style={{ marginBottom: 14 }} data-testid="wizard-add-stage">
        {t("stages.add")}
      </button>
      {plan.stages.length > 0 && (
        <RulesEditor
          rules={plan.rules}
          finals={plan.stages.map(asFinal)}
          places={places}
          grouped={plan.groups > 1}
          problems={checkRules(plan.rules, places, plan.stages.map((s) => s.key))}
          dirty={false}
          working={false}
          onChange={(rules) => onChange({ ...plan, rules })}
          onSave={() => undefined}
        />
      )}
    </details>
  );
}

/** A stage that does not exist yet, as the rules editor reads one. */
const asFinal = (s: WizardStage): FinalView => ({ id: s.key, slug: "", name: s.name, type: s.type, started: false, filledAt: null, doubleElimination: s.doubleElimination, allUpper: true, upper: null, lower: null });
