"use client";

import { useTranslations } from "next-intl";
import type { BracketView } from "@/lib/knockout/match-view";

/** The matches the next round will have, as far as the bracket shows them already; null = nothing left to pair, or a match still undecided. */
export function upcomingMatches(bracket: BracketView): { key: string; a: string; b: string }[] | null {
  const all = bracket.sections.flatMap((s) => s.columns.flatMap((c) => c.matches));
  if (all.length === 0 || !all.some((m) => m.status === "empty")) return null;
  if (all.some((m) => m.status !== "empty" && m.status !== "decided")) return null;
  // Of each bracket the round paired next, not those after it.
  const next = bracket.sections.flatMap((s) => s.columns.find((c) => c.matches.some((m) => m.status === "empty"))?.matches ?? []);
  return next.flatMap((m) => (m.status === "empty" && m.a && m.b ? [{ key: m.key, a: m.a.name, b: m.b.name }] : []));
}

/**
 * Every match of the round is decided: the next round stands ready and the
 * arbiter confirms it (decision 2026-12-30) — it is never paired by itself.
 */
export function KoNextRound({
  matches,
  generating,
  onConfirm,
}: {
  matches: { key: string; a: string; b: string }[];
  generating: boolean;
  onConfirm: () => unknown;
}) {
  const t = useTranslations("knockout");
  return (
    <div className="bg-panel" role="status" data-testid="ko-next-round" style={{ padding: "12px 16px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
      <div style={{ flex: "1 1 240px" }}>
        <p style={{ fontWeight: 600, margin: 0 }}>{t("next.title")}</p>
        {matches.length > 0 && (
          <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", margin: "2px 0 0" }}>
            {matches.map((m) => `${m.a} – ${m.b}`).join(" · ")}
          </p>
        )}
      </div>
      <button type="button" className="bg-btn acc" onClick={() => void onConfirm()} disabled={generating}>
        {t("next.confirm")}
      </button>
    </div>
  );
}
