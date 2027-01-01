"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { StartSplit } from "@/lib/knockout/load-start-split";
import { MIN_PER_BRACKET } from "@/lib/knockout/split-start";
import { putBracketStarts } from "./round-api";

type Entrant = StartSplit["upper"][number];

/**
 * Double elimination with a split start, before round 1: who starts in the
 * upper and who in the lower bracket (docs/plans/double-elimination.md), and who
 * has a bye in the first round. The seeding splits the field; every move saves
 * at once.
 */
export function KoStartSplit({ tournamentId, upper, lower, planned }: { tournamentId: string } & StartSplit) {
  const t = useTranslations("knockout");
  const router = useRouter();
  const [working, setWorking] = useState(false);

  async function save(ids: string[] | null) {
    setWorking(true);
    try {
      const res = await putBracketStarts(tournamentId, ids);
      if (!res.ok) toast.error(res.body.error || t("saveFailed"));
      router.refresh();
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setWorking(false);
    }
  }

  const ids = upper.map((p) => p.id);
  const entrants = upper.length + lower.length;
  // Both numbers set, and they do not add up to the field.
  const sum = planned.upper !== null && planned.lower !== null ? planned.upper + planned.lower : null;
  const sides = [
    { key: "upper", title: t("bracketLabel.winners"), players: upper, move: t("starts.toLower"), arrow: "↓", next: (id: string) => ids.filter((x) => x !== id) },
    { key: "lower", title: t("bracketLabel.losers"), players: lower, move: t("starts.toUpper"), arrow: "↑", next: (id: string) => [...ids, id] },
  ];
  return (
    <section className="bg-panel" style={{ padding: "12px 16px" }} aria-labelledby="ko-start-split" data-testid="ko-start-split">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
        <h3 id="ko-start-split" style={{ fontWeight: 600, margin: 0, flex: "1 1 200px" }}>
          {t("starts.title")}
        </h3>
        <button type="button" className="bg-btn ghost sm" disabled={working} onClick={() => void save(null)}>
          {t("starts.reset")}
        </button>
      </div>
      <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", margin: "4px 0 12px" }}>{t("starts.hint")}</p>
      {sum !== null && sum !== entrants && (
        <p className="bg-panel warn" role="note" style={{ padding: "8px 12px", fontSize: "0.8125rem", marginBottom: 12 }} data-testid="ko-start-mismatch">
          {t("starts.mismatch", { upper: planned.upper!, lower: planned.lower!, sum, count: entrants })}
        </p>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
        {sides.map((side) => (
          <div key={side.key} data-testid={`ko-start-${side.key}`}>
            <h4 style={{ fontSize: "0.875rem", fontWeight: 600, margin: "0 0 4px" }}>
              {side.title} ({side.players.length})
            </h4>
            <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {side.players.map((p) => (
                <li key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", borderBottom: "1px solid var(--bg-rule)" }}>
                  <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                    {p.name}
                    {p.bye && <span className="bg-tag" style={{ marginInlineStart: 8 }}>{t("seeding.byeLabel")}</span>}
                  </span>
                  <button
                    type="button"
                    className="bg-btn ghost sm"
                    title={side.move}
                    aria-label={`${p.name}: ${side.move}`}
                    disabled={working || side.players.length <= MIN_PER_BRACKET}
                    onClick={() => void save(side.next(p.id))}
                  >
                    {side.arrow}
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}
