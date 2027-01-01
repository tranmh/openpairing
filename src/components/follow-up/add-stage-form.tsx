"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { TOURNAMENT_TYPES } from "@/components/tournament/form/wizard-steps";
import { isSystem, isTeamTournament } from "@/lib/tournament-types";

type StageType = (typeof TOURNAMENT_TYPES)[number];

export interface NewStage {
  name: string;
  type: StageType;
  rounds?: number;
  doubleElimination?: boolean;
}

const DOUBLE = "KNOCKOUT_DOUBLE";

/** Name and format of one more stage; everything else is set in its own settings. */
export function AddStageForm({ team, working, onAdd }: { team: boolean; working: boolean; onAdd: (stage: NewStage) => Promise<boolean> }) {
  const t = useTranslations("followUp");
  const tw = useTranslations("wizard");
  const tc = useTranslations("common");
  const tt = useTranslations("tournament");
  const tType = useTranslations("tournamentType");
  const types = TOURNAMENT_TYPES.filter((type) => isTeamTournament(type) === team);
  const options = [
    ...types.map((type) => ({ value: type as string, label: tType(type) })),
    ...(team ? [] : [{ value: DOUBLE, label: `${tType("KNOCKOUT")} · ${tt("doubleElimination")}` }]),
  ];
  const [name, setName] = useState("");
  const [choice, setChoice] = useState<string>(team ? "KNOCKOUT_TEAM" : "KNOCKOUT");
  const [rounds, setRounds] = useState("5");
  const type: StageType = choice === DOUBLE ? "KNOCKOUT" : (choice as StageType);
  const needsRounds = isSystem(type, "SWISS", "SWISS_TEAM");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const added = await onAdd({ name: name.trim(), type, ...(needsRounds ? { rounds: Number(rounds) } : {}), ...(choice === DOUBLE ? { doubleElimination: true } : {}) });
    if (added) setName("");
  }

  return (
    <form onSubmit={(e) => void submit(e)} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
      <div style={{ flex: "1 1 180px" }}>
        <label className="bg-label" htmlFor="stage-name">{tc("name")}</label>
        <input id="stage-name" className="bg-input" required maxLength={80} value={name} placeholder={t("namePlaceholder")} onChange={(e) => setName(e.target.value)} />
      </div>
      <div style={{ flex: "1 1 200px" }}>
        <label className="bg-label" htmlFor="stage-type">{tw("step.format.label")}</label>
        <select id="stage-type" className="bg-select" value={choice} onChange={(e) => setChoice(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>
      {needsRounds && (
        <div style={{ width: 90 }}>
          <label className="bg-label" htmlFor="stage-rounds">{tc("rounds")}</label>
          <input id="stage-rounds" type="number" className="bg-input" required min={1} max={99} value={rounds} onChange={(e) => setRounds(e.target.value)} />
        </div>
      )}
      <button type="submit" className="bg-btn" disabled={working || !name.trim()}>{t("addStage")}</button>
    </form>
  );
}
