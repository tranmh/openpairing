"use client";

import { useTranslations } from "next-intl";
import type { OfficialFindingJson } from "@/lib/league/lineup-findings";

/**
 * The rule findings of a lineup (league WTO port, phase 4; SVW WTO § 13 /
 * § 15: a wrong lineup is played and judged afterwards): which rule, on which
 * board, whom the lineup names there, when it was found (at the lineup or at
 * the report), accepted by the director or open, and a sanction applied
 * (the automatic § 15 (3) Satz 1 one: the whole match; the director's:
 * its boards) or lifted. Shown to the director (lineup dialog, match report) and
 * to the teams' officials (the captain's match page; the opponent's only with
 * its lineup's names). Nothing when there are none.
 */
export function FindingsList({ title, findings, testId }: { title: string; findings: readonly OfficialFindingJson[] | null | undefined; testId: string }) {
  const t = useTranslations("lineups");
  if (!findings || findings.length === 0) return null;
  return (
    <div className="rounded border border-amber-300 p-2 text-xs" data-testid={testId}>
      <p className="font-medium">{title}</p>
      <ul className="mt-1 space-y-0.5">
        {findings.map((f, i) => (
          <li key={`${f.stage}-${f.rule}-${f.board ?? "m"}-${i}`} data-testid={`${testId}-item`}>
            {f.board !== null ? `${t("findings.board", { board: f.board })} ` : ""}
            {f.name ? `${f.name}: ` : ""}
            {t(`rule.${f.rule}`)}
            {f.params && typeof f.params.count === "number" && typeof f.params.limit === "number"
              ? ` (${t("findings.countLimit", { count: f.params.count, limit: f.params.limit })})`
              : ""}
            {` · ${t(`findings.stage.${f.stage}`)}`}
            {` · ${f.accepted ? t("findings.accepted") : t("findings.open")}`}
            {f.sanction === "applied" && f.sanctionBoards
              ? ` · ${t("findings.sanction.appliedBoards", { boards: f.sanctionBoards.join(", ") })}`
              : f.sanction
                ? ` · ${t(`findings.sanction.${f.sanction}`)}`
                : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}
