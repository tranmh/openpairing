"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import type { CalculatorStart } from "@/lib/dwz/calculator-load";
import { estimateDwz, FIRST_DWZ_GAMES, type DwzEstimate, type RatedGame } from "@/lib/dwz/wo2026";

const SCORES = [1, 0.5, 0] as const;
const KEY = { 1: "win", 0.5: "draw", 0: "loss" } as const;
type Score = (typeof SCORES)[number];

/** A field's whole number in its range; null: not (yet) one. */
const whole = (text: string, min: number, max: number): number | null => (/^\d+$/.test(text) && Number(text) >= min && Number(text) <= max ? Number(text) : null);

/** What a win, a draw and a loss would do to the DWZ, and further rounds against assumed opponents. An estimate. */
export function DwzCalculator({ start, birthYear, endYear }: { start: CalculatorStart; birthYear: number | null; endYear: number }) {
  const t = useTranslations("dwzCalc");
  const format = useFormat();
  const { player, games } = start;
  const [dwz, setDwz] = useState(player.dwz > 0 ? String(player.dwz) : "");
  const [index, setIndex] = useState(player.index > 0 ? String(player.index) : "");
  const [born, setBorn] = useState(birthYear ? String(birthYear) : "");
  const [next, setNext] = useState(start.next && start.next.rating > 0 ? String(start.next.rating) : "");
  const [nextScore, setNextScore] = useState<Score>(0.5);
  const [further, setFurther] = useState<{ id: number; rating: string; score: Score }[]>([]);
  const [ids, setIds] = useState(1);

  const rating = dwz === "" ? 0 : whole(dwz, 1, 3500);
  const evaluations = whole(index, 1, 999);
  const year = whole(born, endYear - 110, endYear);
  // Without a DWZ neither the index nor the age plays a part.
  const ready = rating === 0 || (rating !== null && evaluations !== null && year !== null);
  const estimate = (played: RatedGame[]): DwzEstimate | null => (ready ? estimateDwz({ dwz: rating!, index: evaluations ?? 1, age: year === null ? 30 : endYear - year }, played) : null);
  const so: RatedGame[] = games.map((g) => ({ opponent: g.rating, score: g.score }));
  const opponent = next === "" ? 0 : (whole(next, 1, 3500) ?? 0);
  const now = estimate(so);
  const assumed = further.flatMap((f) => (whole(f.rating, 1, 3500) ? [{ opponent: Number(f.rating), score: f.score }] : []));
  const end = estimate([...so, ...(opponent ? [{ opponent, score: nextScore }] : []), ...assumed]);

  const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "±0");
  const text = (e: DwzEstimate | null) => (!e ? "–" : e.kind === "none" ? t("none") : String(e.after));
  const detail = (e: DwzEstimate | null) => {
    if (!e) return "";
    if (e.kind === "none") return t("firstNeeds", { games: e.games, min: FIRST_DWZ_GAMES });
    return e.kind === "first" ? t("first", { games: e.games }) : signed(e.change);
  };
  const scoreSelect = (value: Score, set: (s: Score) => void, label: string) => (
    <select className="bg-select" aria-label={label} value={String(value)} onChange={(e) => set(Number(e.target.value) as Score)}>
      {SCORES.map((s) => <option key={s} value={String(s)}>{t(KEY[s])}</option>)}
    </select>
  );
  const field = (label: string, value: string, set: (v: string) => void, missing: string | null, testid: string) => (
    <label className="bg-field" style={{ width: 170 }}>
      <span className="bg-label">{label}</span>
      <input className="bg-input" inputMode="numeric" value={value} onChange={(e) => set(e.target.value.trim())} aria-invalid={missing !== null} data-testid={testid} />
      {missing && <span role="alert" style={{ fontSize: "0.8125rem" }}>⚠ {missing}</span>}
    </label>
  );

  return (
    <div className="grid grid-cols-1 gap-6" data-testid="dwz-calculator">
      <p className="bg-panel" style={{ margin: 0, padding: "10px 14px" }}>{t("estimateNote")}</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "flex-start" }}>
        {field(t("ownDwz"), dwz, setDwz, rating === null ? t("invalid") : null, "dwz-own")}
        {rating !== 0 && field(t("index"), index, setIndex, evaluations === null ? t("needIndex") : null, "dwz-index")}
        {rating !== 0 && field(t("birthYear"), born, setBorn, year === null ? t("needYear") : null, "dwz-year")}
      </div>

      <section>
        <h3 className="bg-h3" style={{ margin: "0 0 8px" }}>{t("soFar")}</h3>
        {games.length === 0 ? <p style={{ margin: 0 }}>{t("noGames")}</p> : (
          <div style={{ overflowX: "auto" }}>
            <table className="bg-table">
              <thead><tr><th>{t("round")}</th><th>{t("opponent")}</th><th>{t("dwz")}</th><th>{t("result")}</th></tr></thead>
              <tbody>{games.map((g, i) => <tr key={i}><td>{g.round}</td><td>{g.opponent}</td><td>{g.rating > 0 ? g.rating : t("notCounted")}</td><td>{format.number(g.score)}</td></tr>)}</tbody>
            </table>
          </div>
        )}
        {games.length > 0 && <p style={{ margin: "8px 0 0" }} data-testid="dwz-now">{t("now")} <strong>{text(now)}</strong> {detail(now)}</p>}
        {now?.kind === "changed" && now.games > 0 && <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{t("detail", { points: format.number(now.points), expected: format.number(Math.round(now.expected * 100) / 100), k: format.number(now.factor.k) })}</p>}
      </section>

      <section>
        <h3 className="bg-h3" style={{ margin: "0 0 8px" }}>{start.next ? t("nextGame", { round: start.next.round, opponent: start.next.opponent }) : t("nextOpponent")}</h3>
        {field(t("opponentDwz"), next, setNext, start.next && start.next.rating === 0 && next === "" ? t("opponentUnrated") : null, "dwz-next")}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" style={{ marginTop: 12 }}>
          {SCORES.map((s) => {
            const e = opponent ? estimate([...so, { opponent, score: s }]) : now;
            return (
              <div key={s} className="bg-panel" style={{ padding: 14 }} data-testid={`dwz-${KEY[s]}`}>
                <div>{t(KEY[s])}</div>
                <div style={{ fontSize: "1.625rem", fontWeight: 700 }}>{text(e)}</div>
                <div>{detail(e)}</div>
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <h3 className="bg-h3" style={{ margin: "0 0 4px" }}>{t("further")}</h3>
        <p style={{ margin: "0 0 10px", fontSize: "0.8125rem" }}>{t("furtherNote")}</p>
        {opponent > 0 && <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 8 }}><span>{t("nextResult")}</span>{scoreSelect(nextScore, setNextScore, t("nextResult"))}</div>}
        {further.map((f, i) => (
          <div key={f.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 8 }}>
            <input className="bg-input" style={{ width: 130 }} inputMode="numeric" placeholder={t("dwz")} aria-label={t("assumed", { number: i + 1 })} value={f.rating} onChange={(e) => setFurther(further.map((x) => (x.id === f.id ? { ...x, rating: e.target.value.trim() } : x)))} data-testid="dwz-assumed" />
            {scoreSelect(f.score, (score) => setFurther(further.map((x) => (x.id === f.id ? { ...x, score } : x))), t("assumedResult", { number: i + 1 }))}
            <button type="button" className="bg-btn ghost sm" onClick={() => setFurther(further.filter((x) => x.id !== f.id))}>{t("remove")}</button>
          </div>
        ))}
        <button type="button" className="bg-btn ghost sm" onClick={() => { setFurther([...further, { id: ids, rating: "", score: 0.5 }]); setIds(ids + 1); }} data-testid="dwz-add">{t("addRound")}</button>
        {(opponent > 0 || assumed.length > 0) && <p style={{ margin: "12px 0 0", fontSize: "1.125rem" }} data-testid="dwz-end">{t("atTheEnd")} <strong>{text(end)}</strong> {detail(end)}</p>}
      </section>
      <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>
        {t("source")} <a href="https://www.schachbund.de/wertungsordnung.html" target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>{t("sourceLink")}</a>
      </p>
    </div>
  );
}
