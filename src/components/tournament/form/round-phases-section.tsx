"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { SectionsEditor } from "@/components/match-format/sections-editor";
import { PhaseRanges } from "@/components/round-phases/phase-ranges";
import { MAX_PHASE_ROUNDS, offersRoundPhases, phasesTotal, roundPhaseIssues, type RoundPhases } from "@/lib/round-phases/phases";
import { SECTION_DEFAULTS } from "@/lib/match-format/sections";
import { isSystem } from "@/lib/tournament-types";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";

/**
 * The rounds in sections with their own format and weight
 * (src/lib/round-phases/phases.ts): five rounds of rapid, then five of blitz.
 * `locked`: a round exists, the settings PUT refuses a change (ROUND_PHASES_LOCKED).
 */
export function RoundPhasesSection({ values, setValue, locked = false }: Pick<TournamentFormSectionProps, "values" | "setValue"> & { locked?: boolean }) {
  const tPhases = useTranslations("roundPhases");
  const id = useId();
  const phases = (values.roundPhases ?? null) as RoundPhases | null;
  if (!offersRoundPhases(values) || (locked && !phases)) return null;
  // Several games per pairing have their formats there.
  if (!phases && (values.encounterGames ?? 1) > 1) return null;

  const swiss = isSystem(values.type, "SWISS");
  const change = (next: RoundPhases | null) => {
    setValue("roundPhases", next, { shouldDirty: true });
    if (next && swiss) setValue("rounds", phasesTotal(next.sections), { shouldDirty: true });
  };
  const start = (): RoundPhases => {
    const first = Math.max(1, Math.ceil((swiss ? values.rounds || 10 : 10) / 2));
    return { sections: [{ ...section("RAPID"), rounds: first }, { ...section("BLITZ"), rounds: first }], restart: false };
  };

  return (
    <div data-testid="round-phases-section" style={{ paddingTop: 14, marginBottom: 18, borderTop: "1px solid var(--bg-rule)" }}>
      <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{tPhases("title")}</h3>
      {locked && (
        <p className="bg-panel warn" role="note" style={{ padding: "8px 12px", fontSize: "0.8125rem", marginBottom: 12 }}>
          {tPhases("lockedHint")}
        </p>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: phases ? 10 : 4 }}>
        <input id={id} type="checkbox" checked={Boolean(phases)} disabled={locked} onChange={(e) => change(e.target.checked ? start() : null)} />
        <label htmlFor={id} className="bg-label" style={{ marginBottom: 0 }}>{tPhases("several")}</label>
      </div>
      {help(tPhases("hint"))}
      {phases && (
        <div style={{ marginTop: 12 }}>
          <SectionsEditor
            unit="rounds"
            sections={phases.sections.map(({ rounds, ...s }) => ({ ...s, games: rounds }))}
            onChange={(sections) => change({ ...phases, sections: sections.map(({ games, ...s }) => ({ ...s, rounds: games })) })}
            disabled={locked}
            maxGames={MAX_PHASE_ROUNDS}
          />
          <p style={{ margin: "8px 0 0", fontSize: "0.8125rem" }}>
            <PhaseRanges phases={phases} total={swiss ? values.rounds : undefined} />
          </p>
          {help(tPhases("lastSection"))}
          {swiss && phases.sections.length > 1 && (
            <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: "12px 0 0" }}>
              <legend className="bg-label">{tPhases("pairing")}</legend>
              {([false, true] as const).map((restart) => (
                <label key={String(restart)} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.875rem", padding: "2px 0" }}>
                  <input type="radio" name={`${id}-pairing`} checked={phases.restart === restart} onChange={() => change({ ...phases, restart })} />
                  {tPhases(restart ? "pairing_restart" : "pairing_overall")}
                </label>
              ))}
              {help(tPhases("pairingHelp"))}
            </fieldset>
          )}
          <div aria-live="polite">
            {roundPhaseIssues(values).map((issue) => (
              <div key={issue}>{errMsg(tPhases(`issue_${issue}`))}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const section = (format: "RAPID" | "BLITZ") => ({ format, timeControl: SECTION_DEFAULTS[format].timeControl, weight: 1 });
