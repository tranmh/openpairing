"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CARD_KINDS, CARD_SIZES, cardSheet, type CardKind } from "@/lib/hall/cards";

/** Name badges and table cards: size, number on a sheet, and whose. */
export function CardsForm({ tournamentId, rounds, current, players }: { tournamentId: string; rounds: number[]; current: number | null; players: { rank: number; name: string; club: string | null }[] }) {
  const t = useTranslations("cards");
  const tc = useTranslations("common");
  const [kind, setKind] = useState<CardKind>("badges");
  const [size, setSize] = useState({ width: "90", height: "55" });
  const [perPage, setPerPage] = useState("");
  const [round, setRound] = useState(current ?? rounds[0] ?? 0);
  const [range, setRange] = useState({ from: "1", to: "" });
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [filter, setFilter] = useState("");
  const [width, height] = [Number(size.width), Number(size.height)];
  const valid = Number.isInteger(width) && Number.isInteger(height) && width >= 40 && height >= 25;
  const max = valid ? cardSheet(width, height).max : 0;
  const preset = CARD_SIZES.findIndex((s) => s.width === width && s.height === height);
  const query = new URLSearchParams({
    kind,
    width: size.width,
    height: size.height,
    ...(perPage && Number(perPage) <= max ? { perPage } : {}),
    ...(kind === "tables" ? { round: String(round) } : {}),
    ...(kind === "numbers" ? { ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}) } : chosen.size > 0 ? { players: [...chosen].join(",") } : {}),
  });
  const shown = players.filter((p) => `${p.name} ${p.club ?? ""}`.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const ready = max > 0 && (kind !== "tables" || rounds.length > 0);

  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 720 }}>
      <fieldset style={{ border: 0, margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: 16 }}>
        <legend className="bg-label">{t("what")}</legend>
        {CARD_KINDS.map((k) => (
          <label key={k} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
            <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /> {t(k)}
          </label>
        ))}
      </fieldset>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
        <label className="bg-field" style={{ width: 170 }}>
          <span className="bg-label">{t("size")}</span>
          <select className="bg-select" value={preset} onChange={(e) => { const s = CARD_SIZES[Number(e.target.value)]; if (s) { setSize({ width: String(s.width), height: String(s.height) }); setPerPage(""); } }}>
            {CARD_SIZES.map((s, i) => (
              <option key={i} value={i}>{s.width} × {s.height} mm</option>
            ))}
            {preset === -1 && <option value={-1}>{t("ownSize")}</option>}
          </select>
        </label>
        {(["width", "height"] as const).map((side) => (
          <label key={side} className="bg-field" style={{ width: 120 }}>
            <span className="bg-label">{t(side)}</span>
            <input type="number" min={side === "width" ? 40 : 25} max={side === "width" ? 210 : 297} className="bg-input" value={size[side]} onChange={(e) => { setSize({ ...size, [side]: e.target.value }); setPerPage(""); }} />
          </label>
        ))}
        <label className="bg-field" style={{ width: 150 }}>
          <span className="bg-label">{t("perPage")}</span>
          <select className="bg-select" value={perPage || String(max)} onChange={(e) => setPerPage(e.target.value)} data-testid="cards-per-page">
            {Array.from({ length: max }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
        </label>
      </div>
      {kind === "tables" && (rounds.length === 0 ? <p style={{ margin: 0 }}>{t("noRound")}</p> : (
        <label className="bg-field" style={{ width: 120 }}>
          <span className="bg-label">{tc("round")}</span>
          <select className="bg-select" value={round} onChange={(e) => setRound(Number(e.target.value))}>
            {rounds.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
      ))}
      {kind === "numbers" && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          {(["from", "to"] as const).map((end) => (
            <label key={end} className="bg-field" style={{ width: 130 }}>
              <span className="bg-label">{t(end)}</span>
              <input type="number" min={1} max={9999} className="bg-input" value={range[end]} placeholder={end === "to" ? t("last") : undefined} onChange={(e) => setRange({ ...range, [end]: e.target.value })} />
            </label>
          ))}
        </div>
      )}
      {kind !== "numbers" && (
        <details>
          <summary style={{ cursor: "pointer" }}>{chosen.size === 0 ? t("everybody") : t("chosen", { count: chosen.size })}</summary>
          <input type="search" className="bg-input" style={{ margin: "8px 0", maxWidth: 320 }} aria-label={tc("search")} placeholder={tc("search")} value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div style={{ maxHeight: 320, overflowY: "auto", border: "1px solid var(--bg-rule)", padding: 8, display: "grid", gap: 4 }} data-testid="cards-players">
            {shown.map((p, i) => (
              <label key={`${p.rank}-${i}`} style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                <input type="checkbox" checked={chosen.has(p.rank)} onChange={(e) => { const next = new Set(chosen); if (e.target.checked) next.add(p.rank); else next.delete(p.rank); setChosen(next); }} />
                <span>{p.name}{p.club && <span style={{ color: "var(--bg-muted)" }}> · {p.club}</span>}</span>
              </label>
            ))}
          </div>
        </details>
      )}
      <div>
        {ready ? (
          <a className="bg-btn" href={`/api/tournaments/${tournamentId}/cards?${query}`} target="_blank" rel="noopener" data-testid="cards-pdf">{t("create")}</a>
        ) : (
          <button type="button" className="bg-btn" disabled>{t("create")}</button>
        )}
        <p style={{ margin: "8px 0 0", fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{t("note")}</p>
      </div>
    </div>
  );
}
