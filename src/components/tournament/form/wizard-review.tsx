"use client";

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

/** Read-only summary shown on the final step. */
export function Review({
  data,
  pipeline,
}: {
  data: TournamentFormValues;
  /** Multi-stage pipeline summary row; absent for a classic single-format event. */
  pipeline?: { label: string; value: string };
}) {
  const t = useTranslations("tournament");
  const tw = useTranslations("wizard");
  const tType = useTranslations("tournamentType");
  const tTc = useTranslations("timeControlType");
  const tc = useTranslations("common");
  const isTeam = isTeamTournament(data.type);
  const isWam = isSystem(data.type, "WAM");
  const isKnockout = isKnockoutTournament(data.type);
  const notSet = tw("notSet");

  const rows: { label: string; value: string }[] = [
    { label: t("tournamentName"), value: data.name || notSet },
    { label: t("tournamentType"), value: tType(data.type) },
  ];
  if (pipeline) {
    rows.push(pipeline);
  }
  if (data.dateFrom || data.dateTo) {
    rows.push({ label: t("dateFrom"), value: [data.dateFrom, data.dateTo].filter(Boolean).join(" – ") });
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
  if (isKnockout) {
    rows.push({
      label: t("bracketFormat"),
      value: data.koBracketFormat === "DOUBLE_ELIMINATION" ? t("doubleElimination") : t("singleElimination"),
    });
  }
  rows.push({ label: t("timeControlType"), value: tTc(data.timeControlType) });
  rows.push({
    label: tw("ratedLabel"),
    value: [data.ratedFide ? "FIDE" : null, data.ratedNational ? t("ratedNational") : null]
      .filter(Boolean)
      .join(", ") || tc("no"),
  });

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
      <p style={{ marginTop: 16, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{tw("reviewNote")}</p>
      <p style={{ marginTop: 6, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{tw("defaultTiebreaksNote")}</p>
    </>
  );
}
