"use client";

import { useTranslations } from "next-intl";
import { PlayerName } from "@/components/pairing/player-card";
import type { FinalView, FollowUpView } from "@/lib/follow-up/load";
import { previewFinal } from "@/lib/follow-up/preview";
import { splitTies, type Assignment, type PlacedEntrant } from "@/lib/follow-up/rules";
import { WaySelect } from "./way-select";

/** Who goes where, before it is written: every entrant can be moved by hand. */
export function TransferPreview({
  view,
  assigned,
  moved,
  started,
  blocked,
  working,
  onMove,
  onReset,
  onTransfer,
}: {
  view: FollowUpView;
  assigned: ReadonlyMap<string, Assignment>;
  moved: ReadonlySet<string>;
  started: ReadonlySet<string>;
  blocked: boolean;
  working: boolean;
  onMove: (id: string, way: Assignment | null) => void;
  onReset: () => void;
  onTransfer: () => void;
}) {
  const t = useTranslations("followUp");
  const tEmbed = useTranslations("playerProfile.embed");
  const tk = useTranslations("knockout");
  const tp = useTranslations("player");
  const ties = splitTies(view.entrants, assigned);
  const open = view.finals.filter((f) => !f.started);
  const out = view.entrants.filter((e) => !assigned.has(e.id));

  /** "Group A · 2." */
  const origin = (e: PlacedEntrant) => {
    const label = e.group === null ? null : view.groups[e.group];
    // WAM groups are plain numbers.
    const group = label && /^\d+$/.test(label) ? `${tp("group")} ${label}` : label;
    return [group, e.place === null ? null : `${e.place}.`].filter(Boolean).join(" · ");
  };
  const row = (e: PlacedEntrant, bye: boolean) => (
    <li key={e.id} data-testid="stage-entrant" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "5px 0", borderBottom: "1px solid var(--bg-rule)" }}>
      <span style={{ flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>
        <PlayerName id={view.team ? undefined : e.id} name={e.name} /> <span style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>{origin(e)}</span>
        {bye && <span className="bg-tag" style={{ marginInlineStart: 6 }}>{tk("seeding.byeLabel")}</span>}
        {e.withdrawn && <span className="bg-tag" style={{ marginInlineStart: 6 }}>{tp("withdrawn")}</span>}
        {ties.has(e.id) && <span className="bg-tag warn" style={{ marginInlineStart: 6 }}>{t("tied")}</span>}
        {moved.has(e.id) && <span className="bg-tag" style={{ marginInlineStart: 6 }}>{t("byHand")}</span>}
      </span>
      <WaySelect value={assigned.get(e.id) ?? null} finals={started.has(assigned.get(e.id)?.targetId ?? "") ? view.finals : open} label={`${t("rules")}: ${e.name}`} disabled={working || started.has(assigned.get(e.id)?.targetId ?? "")} onChange={(way) => onMove(e.id, way)} />
    </li>
  );
  const list = (entrants: readonly PlacedEntrant[], byes: ReadonlySet<string>) => <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>{entrants.map((e) => row(e, byes.has(e.id)))}</ol>;

  const card = (f: FinalView) => {
    const { entrants, split, byes } = previewFinal(f, view.entrants, assigned);
    const sum = split && f.upper !== null && f.lower !== null ? f.upper + f.lower : null;
    return (
      <div key={f.id} data-testid="stage-preview">
        <h3 style={{ fontSize: "0.9375rem", fontWeight: 600, margin: "0 0 4px" }}>
          {f.name} ({entrants.length})
          {f.started && <span className="bg-tag" style={{ marginInlineStart: 8 }}>{t("started")}</span>}
        </h3>
        {sum !== null && sum !== entrants.length && (
          <p role="note" style={{ fontSize: "0.8125rem", borderInlineStart: "3px solid var(--bg-warn)", padding: "4px 10px" }}>
            {tk("starts.mismatch", { upper: f.upper!, lower: f.lower!, sum, count: entrants.length })}
          </p>
        )}
        {split
          ? ([
              ["winners", split.upper],
              ["losers", split.lower],
            ] as const).map(([side, ids]) => (
              <div key={side}>
                <h4 style={{ fontSize: "0.8125rem", fontWeight: 600, margin: "10px 0 2px" }}>
                  {tk(side === "winners" ? "bracketLabel.winners" : "bracketLabel.losers")} ({ids.size})
                </h4>
                {list(entrants.filter((e) => ids.has(e.id)), byes)}
              </div>
            ))
          : list(entrants, byes)}
      </div>
    );
  };

  return (
    <section className="bg-panel" style={{ padding: "14px 16px" }} aria-labelledby="stage-transfer">
      <h2 id="stage-transfer" style={{ fontSize: "1.125rem", margin: "0 0 4px" }}>{tEmbed("preview")}</h2>
      <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", margin: "0 0 12px" }}>{view.finished ? t("previewHint") : t("notFinished")}</p>
      {view.entrants.length > 0 && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))", gap: 20 }}>
            {view.finals.map(card)}
            {out.length > 0 && (
              <div data-testid="stage-out">
                <h3 style={{ fontSize: "0.9375rem", fontWeight: 600, margin: "0 0 4px" }}>{t("eliminated")} ({out.length})</h3>
                {list(out, new Set())}
              </div>
            )}
          </div>
          {open.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
              <button type="button" className="bg-btn" disabled={blocked || !open.some((f) => [...assigned.values()].some((a) => a.targetId === f.id))} onClick={onTransfer}>
                {t("transfer")}
              </button>
              <button type="button" className="bg-btn ghost" disabled={working} onClick={onReset}>{t("redistribute")}</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
