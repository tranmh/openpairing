"use client";

import type { ReactNode } from "react";
import { useFormat } from "@/i18n/use-format";
import { NO_STAGES, type StagePlan } from "@/lib/wizard/stage-plan";
import { WizardFlow } from "./wizard-flow";
import { offersRoundPhases, readRoundPhases } from "@/lib/round-phases/phases";
import { PhaseRanges } from "@/components/round-phases/phase-ranges";
import { wamGroupSize } from "@/lib/wam/group-size-solver";
import { useTranslations } from "next-intl";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import {
  isTeamTournament,
  isKnockoutTournament,
  isRoundRobinSystem,
  isSystem,
} from "@/lib/tournament-types";
import { GROUP_KNOCKOUT_FORM } from "@/lib/wam/game-form";
import { useSectionsText } from "@/components/match-format/game-format";

/** Read-only summary shown on the final step. */
export function Review({
  data,
  pipeline,
  plan = NO_STAGES,
}: {
  data: TournamentFormValues;
  /** Multi-stage pipeline summary row; absent for a classic single-format event. */
  pipeline?: { label: string; value: string };
  /** Groups, finals and who goes where; none for a simple tournament. */
  plan?: StagePlan;
}) {
  const fmt = useFormat();
  const t = useTranslations("tournament");
  const tw = useTranslations("wizard");
  const tType = useTranslations("tournamentType");
  const tTc = useTranslations("timeControlType");
  const tc = useTranslations("common");
  const tm = useTranslations("matchFormat");
  const tp = useTranslations("roundPhases");
  const sectionsText = useSectionsText();
  const isTeam = isTeamTournament(data.type);
  const isWam = isSystem(data.type, "WAM");
  const isKnockout = isKnockoutTournament(data.type);
  const notSet = tw("notSet");

  const rows: { label: string; value: ReactNode }[] = [
    { label: t("tournamentName"), value: data.name || notSet },
    { label: t("tournamentType"), value: tType(data.isMatch ? "MATCH" : data.type) },
  ];
  if (pipeline) {
    rows.push(pipeline);
  }
  if (data.dateFrom || data.dateTo) {
    rows.push({ label: t("dateFrom"), value: [data.dateFrom, data.dateTo].filter((d): d is string => Boolean(d)).filter((d, i, all) => all.indexOf(d) === i).map((d) => fmt.date(d)).join(" – ") });
  }
  if (isTeam || isWam) {
    rows.push({ label: isWam ? t("wamGroupSize") : t("numberOfBoards"), value: String(isWam ? wamGroupSize(data.boardCount) : (data.boardCount ?? 1)) });
  }
  if (isWam) {
    rows.push({ label: t("wamGameForm"), value: t(data.wamGameForm === GROUP_KNOCKOUT_FORM ? "wamFormKnockout" : "wamFormRoundRobin") });
  }
  if (isRoundRobinSystem(data.type) && data.rrMode !== "manual") {
    rows.push({ label: t("cycles"), value: String(data.replays ?? 1) });
  }
  if (!isKnockout && !isWam && !isRoundRobinSystem(data.type)) {
    rows.push({ label: t("roundsLabel"), value: String(data.rounds) });
  }
  const phases = offersRoundPhases(data) ? readRoundPhases(data.roundPhases) : null;
  if (phases) {
    rows.push({ label: tp("title"), value: <PhaseRanges phases={phases} total={isSystem(data.type, "SWISS") ? data.rounds : undefined} /> });
  }
  const sections = (isKnockout ? data.matchSections : data.encounterSections) ?? null;
  if (sections) {
    rows.push({ label: tm("games"), value: sectionsText(sections) });
  }
  if (isKnockout && !data.isMatch) {
    rows.push({
      label: t("bracketFormat"),
      value: data.koBracketFormat === "DOUBLE_ELIMINATION" ? t("doubleElimination") : t("singleElimination"),
    });
  }
  if (!data.isMatch) rows.push({ label: t("timeControlType"), value: tTc(data.timeControlType) });
  rows.push({
    label: tw("ratedLabel"),
    value: [data.ratedFide ? "FIDE" : null, data.ratedNational ? t("ratedNational") : null]
      .filter(Boolean)
      .join(", ") || tc("no"),
  });

  rows.push({
    label: tw("step.registration.label"),
    value: data.registrationOpen
      ? [
          tw("registrationOn"),
          data.registrationDeadline ? tw("registrationUntil", { date: fmt.date(data.registrationDeadline) }) : null,
          data.registrationMaxPlayers ? tw("registrationMax", { count: data.registrationMaxPlayers }) : null,
        ]
          .filter(Boolean)
          .join(", ")
      : tw("registrationOff"),
  });
  const format = phases ? <PhaseRanges phases={phases} total={isSystem(data.type, "SWISS") ? data.rounds : undefined} /> : sections ? sectionsText(sections) : tTc(data.timeControlType);

  return (
    <>
      <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 24px", margin: 0 }}>
        {rows.map((r) => (
          <div key={r.label} style={{ display: "contents" }}>
            <dt style={{ color: "var(--bg-muted)", fontSize: "0.8125rem" }}>{r.label}</dt>
            <dd style={{ margin: 0, fontWeight: 500 }}>{r.value}</dd>
          </div>
        ))}
      </dl>
      <WizardFlow data={data} plan={plan} format={format} />
      <p style={{ marginTop: 16, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{tw("reviewNote")}</p>
      <p style={{ marginTop: 6, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{tw("defaultTiebreaksNote")}</p>
    </>
  );
}
