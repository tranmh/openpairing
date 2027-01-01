"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";
import { placeOf } from "@/lib/hall/plan";
import type { HallView } from "@/lib/hall/public-hall";
import { PlaceText } from "@/components/player-reports/my-round";
import { HallMap, type HallMark } from "./hall-map";

const POLL_MS = 5_000;

/**
 * The hall plan to look something up: a board or a name. `own`: the visitor's
 * tables, shown from the start; `reported`: the tables with an open report
 * (the arbiter's page).
 */
export function HallFinder({ url, initial, own = [], reported, about }: { url: string; initial: HallView; own?: readonly number[]; reported?: ReadonlySet<string>; about?: (playerIds: readonly string[]) => ReactNode }) {
  const t = useTranslations("hallPlan");
  const tc = useTranslations("common");
  const [view, setView] = useState(initial);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void apiFetch<HallView>(url, { cache: "no-store", errorBody: "skip" })
        .then((r) => r.ok && setView(r.data))
        .catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [url]);

  const { layout, tables, round } = view;
  const wanted = query.trim().toLocaleLowerCase();
  const hits = useMemo(() => {
    if (!wanted) return [];
    if (/^\d+$/.test(wanted)) return [Number(wanted)];
    return tables.filter((x) => [x.white.name, x.black.name].some((n) => n.toLocaleLowerCase().includes(wanted))).map((x) => x.number);
  }, [wanted, tables]);
  const shown = wanted ? hits : picked !== null ? [picked] : own;
  const byNumber = new Map(tables.map((x) => [x.number, x]));
  const marks = new Map<string, HallMark>();
  const titles = new Map<string, string>();
  for (const item of layout.rooms.flatMap((r) => r.items)) {
    const seated = item.kind === "table" && item.board ? byNumber.get(item.board) : undefined;
    if (seated) titles.set(item.id, `${t("tableNumber", { number: seated.number })}: ${seated.white.name} – ${seated.black.name}`);
    if (seated && reported && (reported.has(seated.white.id) || reported.has(seated.black.id))) marks.set(item.id, "reported");
    if (item.board && shown.includes(item.board)) marks.set(item.id, "found");
  }

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <label className="bg-field" style={{ maxWidth: 380 }}>
        <span className="bg-label">{t("search")}</span>
        <input type="search" className="bg-input" value={query} onChange={(e) => { setQuery(e.target.value); setPicked(null); }} data-testid="hall-search" />
      </label>
      <div aria-live="polite" data-testid="hall-hits">
        {wanted && hits.length === 0 && <p style={{ margin: 0 }}>{t("notFound")}</p>}
        {shown.length > 0 && (
          <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 8 }}>
            {shown.slice(0, 20).map((number) => {
              const seated = byNumber.get(number);
              const place = placeOf(layout, number);
              return (
                <li key={number} className="bg-panel" style={{ padding: "8px 12px" }}>
                  <strong style={{ fontSize: "1.125rem" }}>{t("tableNumber", { number })}</strong>
                  {seated && <div>{round !== null && `${tc("round")} ${round}: `}{seated.white.name} – {seated.black.name}{seated.section && ` (${seated.section})`}</div>}
                  <div style={{ color: "var(--bg-muted)" }}>{place ? <PlaceText place={place} /> : t("noTable")}</div>
                  {seated && about?.([seated.white.id, seated.black.id])}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {layout.rooms.map((room) => (
        <section key={room.id}>
          <h3 className="bg-h3" style={{ marginBottom: 6 }}>{room.name}</h3>
          <HallMap room={room} marks={marks} titles={titles} onPress={(item) => { if (item.board) { setPicked(item.board); setQuery(""); } }} />
        </section>
      ))}
    </div>
  );
}
