"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  teamByeEngineScore,
  teamByeMatchPointChoices,
  type TeamScoringSettings,
} from "@/lib/team/bye-points";
import { errMsg, help } from "./field-helpers";

/**
 * `matchPointsForBye` (altbach-day FINDING-16): what a team bye is worth in
 * the team standings, which is also the match outcome the Swiss team engine
 * counts it as (src/lib/team/bye-points.ts). Offered as the values the scoring
 * system has — a lost, drawn or won match (0..boards under 1-½-0) — each
 * labelled with that outcome. Shared by the expert form's scoring section and
 * the wizard's scoring step; shown for SWISS_TEAM and RR_TEAM (a knockout bye
 * is advancement, not scored).
 *
 * A stored value the scoring system does not have (the scoring changed after
 * it was set) moves to the value of the same outcome. The choices and the
 * outcomes come from the division's whole scoring (`scoring`: the system and
 * a league's own match points, Phase 2b review finding 8) — the rule the
 * schema validates by — so a bye worth a league's 3-point win stays 3.
 */
export function TeamByeMatchPointsField({
  value,
  scoring,
  boardCount,
  onChange,
  error,
}: {
  value: number | undefined;
  /** The scoring system with the division's match-point overrides. */
  scoring: TeamScoringSettings;
  boardCount: number;
  onChange: (value: number) => void;
  error?: string;
}) {
  const t = useTranslations("tournament");
  const boards = Number.isFinite(boardCount) && boardCount > 0 ? boardCount : 1;
  const choices = teamByeMatchPointChoices(scoring, boards);
  const current = value ?? 0;
  const outcomeOf = (points: number) => {
    const score = teamByeEngineScore({ ...scoring, matchPointsForBye: points, boardCount: boards });
    return score === 1 ? "won" : score === 0.5 ? "drawn" : "lost";
  };
  const label = (points: number) => t("matchPointsForByeOption", { points, outcome: outcomeOf(points) });

  const valid = choices.includes(current);
  useEffect(() => {
    if (valid) return;
    // Keep the outcome: the highest value of the scoring system that the
    // engine reads as the same match result, else 0.
    const outcome = outcomeOf(current);
    const same = choices.filter((c) => outcomeOf(c) === outcome);
    onChange(same.length > 0 ? same[same.length - 1] : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the value leaves the choices
  }, [valid, choices.join(","), boards]);

  return (
    <div className="bg-field">
      <label htmlFor="matchPointsForBye" className="bg-label">{t("matchPointsForBye")}</label>
      <Select
        value={String(current)}
        onValueChange={(v) => onChange(Number(v))}
        items={Object.fromEntries(choices.map((c) => [String(c), label(c)]))}
      >
        <SelectTrigger id="matchPointsForBye">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {choices.map((c) => (
            <SelectItem key={c} value={String(c)}>{label(c)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {errMsg(error)}
      {help(t("matchPointsForByeHelp"))}
    </div>
  );
}
