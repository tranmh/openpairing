"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/components/league/confirm-dialog";
import type { FinalView } from "@/lib/follow-up/load";

/** The further stages: each with its own settings; removable until its first round. `children`: the form that adds one. */
export function StageList({
  finals,
  working,
  onDelete,
  children,
}: {
  finals: readonly FinalView[];
  working: boolean;
  onDelete: (final: FinalView) => Promise<boolean>;
  children: ReactNode;
}) {
  const t = useTranslations("followUp");
  const tNav = useTranslations("tournamentNav");
  const tc = useTranslations("common");
  const tt = useTranslations("tournament");
  const tType = useTranslations("tournamentType");
  const [deleting, setDeleting] = useState<FinalView | null>(null);
  return (
    <section className="bg-panel" style={{ padding: "14px 16px" }} aria-labelledby="further-stages">
      <h2 id="further-stages" style={{ fontSize: "1.125rem", margin: "0 0 8px" }}>{tNav("stages")}</h2>
      <ul style={{ listStyle: "none", margin: "0 0 14px", padding: 0 }}>
        {finals.map((f) => (
          <li
            key={f.id}
            data-testid="further-stage"
            style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid var(--bg-rule)" }}
          >
            <span style={{ flex: "1 1 220px", minWidth: 0 }}>
              <Link href={`/tournaments/${f.id}`} style={{ fontWeight: 600 }}>{f.name}</Link>
              <span style={{ display: "block", fontSize: "0.8125rem", color: "var(--bg-muted)" }}>
                {tType(f.isMatch ? "MATCH" : f.type)}
                {f.doubleElimination && ` · ${tt("doubleElimination")}`}
              </span>
            </span>
            {f.started && <span className="bg-tag">{t("started")}</span>}
            <Link href={`/tournaments/${f.id}/edit`} className="bg-btn ghost sm">{tt("settings")}</Link>
            {!f.started && (
              <button type="button" className="bg-btn ghost sm" disabled={working} aria-label={`${tc("delete")}: ${f.name}`} onClick={() => setDeleting(f)}>
                {tc("delete")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {children}
      <ConfirmDialog
        open={deleting !== null}
        title={deleting?.name ?? ""}
        description={t("deleteStage")}
        confirmLabel={tc("delete")}
        busy={working}
        destructive
        testId="delete-stage"
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) void onDelete(deleting).then(() => setDeleting(null));
        }}
      />
    </section>
  );
}
