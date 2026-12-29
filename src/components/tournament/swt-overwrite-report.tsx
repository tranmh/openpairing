"use client";

import { useTranslations } from "next-intl";
import type { BlockPayload } from "@/lib/blocks/response";
import type { OverwriteReport } from "@/lib/ingest/overwrite-plan";
import { evidenceMatches, reportLines } from "./swt-overwrite-logic";

/**
 * The change report of an SWT update (the preview): the counts first, the
 * names under disclosures, removals and possible renames highlighted, then
 * every confirmation the update needs (accepted by pressing "Update").
 */
export function SwtOverwriteReport({
  report,
  confirmations,
  warningCount,
}: {
  report: OverwriteReport;
  confirmations: BlockPayload[];
  warningCount: number;
}) {
  const t = useTranslations("swtOverwrite");
  const p = report.players;
  const changed = p.kept.filter((k) => k.changes.length > 0);
  const byEvidence = evidenceMatches(report);
  return (
    <div className="space-y-3 text-sm">
      <ul className="space-y-1" aria-label={t("summary")}>
        {reportLines(report).map((line) => (
          <li key={line.key} className={line.key === "removed" ? "font-medium text-destructive" : undefined}>
            {line.key === "kept"
              ? t("line.kept", { count: line.count, changed: line.changed })
              : t(`line.${line.key}`, { count: line.count })}
          </li>
        ))}
        {report.status.from !== report.status.to && (
          <li>{t("line.status", { from: report.status.from, to: report.status.to })}</li>
        )}
        {report.plannedRounds.from !== report.plannedRounds.to && (
          <li>{t("line.plannedRounds", { from: report.plannedRounds.from, to: report.plannedRounds.to })}</li>
        )}
        {warningCount > 0 && <li>{t("line.warnings", { count: warningCount })}</li>}
      </ul>

      {p.possibleRenames.length > 0 && (
        <div className="rounded-md border border-amber-500/60 p-2">
          <p className="font-medium">{t("possibleRenames")}</p>
          <ul className="list-disc pl-5">
            {p.possibleRenames.map((r) => (
              <li key={r.removed.id}>{t("renamePair", { removed: r.removed.name, added: r.added.name })}</li>
            ))}
          </ul>
          <p className="text-muted-foreground">{t("possibleRenamesHint")}</p>
        </div>
      )}

      {p.removed.length > 0 && (
        <details open className="rounded-md border border-destructive/50 p-2">
          <summary className="cursor-pointer font-medium">{t("removedNames", { count: p.removed.length })}</summary>
          <ul className="list-disc pl-5">
            {p.removed.map((r) => (
              <li key={r.id}>{r.name}</li>
            ))}
          </ul>
        </details>
      )}
      {p.added.length > 0 && (
        <details className="rounded-md border p-2">
          <summary className="cursor-pointer">{t("addedNames", { count: p.added.length })}</summary>
          <ul className="list-disc pl-5">
            {p.added.map((a) => (
              <li key={a.pairingNumber}>{a.name}</li>
            ))}
          </ul>
        </details>
      )}
      {(p.withdrawn.length > 0 || p.reinstated.length > 0) && (
        <details className="rounded-md border p-2">
          <summary className="cursor-pointer">{t("activeChanges", { count: p.withdrawn.length + p.reinstated.length })}</summary>
          <ul className="list-disc pl-5">
            {p.withdrawn.map((w) => (
              <li key={`w-${w.id}`}>{t("withdrawnName", { name: w.name })}</li>
            ))}
            {p.reinstated.map((w) => (
              <li key={`r-${w.id}`}>{t("reinstatedName", { name: w.name })}</li>
            ))}
          </ul>
        </details>
      )}
      {changed.length > 0 && (
        <details className="rounded-md border p-2">
          <summary className="cursor-pointer">{t("changedNames", { count: changed.length })}</summary>
          <ul className="list-disc pl-5">
            {changed.map((k) => (
              <li key={k.id}>
                {k.name}: {k.changes.map((c) => `${c.field} ${String(c.from ?? "–")} → ${String(c.to ?? "–")}`).join("; ")}
              </li>
            ))}
          </ul>
        </details>
      )}
      {byEvidence.length > 0 && (
        <details className="rounded-md border p-2">
          <summary className="cursor-pointer">{t("evidenceNames", { count: byEvidence.length })}</summary>
          <ul className="list-disc pl-5">
            {byEvidence.map((k) => (
              <li key={k.id}>{t(`matchedBy.${k.matchedBy}`, { name: k.name })}</li>
            ))}
          </ul>
        </details>
      )}
      {report.rounds.changed.length > 0 && (
        <details className="rounded-md border p-2">
          <summary className="cursor-pointer">{t("roundsChangedTitle", { count: report.rounds.changed.length })}</summary>
          <ul className="list-disc pl-5">
            {report.rounds.changed.map((r) => (
              <li key={r.roundNumber}>
                {t("roundChange", { round: r.roundNumber, pairings: r.pairingsChanged ? 1 : 0, results: r.resultsChanged })}
              </li>
            ))}
          </ul>
        </details>
      )}

      {confirmations.length > 0 && (
        <div className="space-y-2 rounded-md border border-amber-500/60 p-2">
          <p className="font-medium">{t("confirmTitle")}</p>
          {confirmations.map((c) => (
            <div key={c.code}>
              <p>{c.reason}</p>
              {c.consequence && <p className="text-muted-foreground">{c.consequence}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
