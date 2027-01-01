"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { PlayerName } from "@/components/pairing/player-card";
import { getResultLabel } from "@/lib/pairing/result-display";
import { TOP_UPSETS, type Upset } from "@/lib/reports/upsets";

/** The biggest upsets: the first ten, all of them on request. */
export function UpsetsTable({ upsets }: { upsets: readonly Upset[] }) {
  const t = useTranslations("upsets");
  const ta = useTranslations("dwzArchive");
  const tc = useTranslations("common");
  const [all, setAll] = useState(false);
  if (upsets.length === 0) return <p style={{ color: "var(--bg-muted)" }}>{t("none")}</p>;
  const player = (p: { id: string; name: string; rating: number }, { kind, tournamentId }: Upset) => (
    <>
      <span style={{ fontWeight: 500, overflowWrap: "anywhere" }}><PlayerName id={p.id} name={p.name} of={tournamentId} /></span>{" "}
      <span className="num" style={{ color: "var(--bg-muted)", whiteSpace: "nowrap" }}>
        {kind === "DWZ" ? "DWZ" : "Elo"} {p.rating}
      </span>
    </>
  );
  return (
    <div data-testid="upsets">
      <div style={{ overflowX: "auto" }}>
        <table className="bg-table ko-upsets">
          <thead>
            <tr>
              <th scope="col" className="rank">#</th>
              <th scope="col">{tc("round")}</th>
              <th scope="col">{tc("white")}</th>
              <th scope="col" className="center">{tc("result")}</th>
              <th scope="col">{tc("black")}</th>
              <th scope="col" className="right">{ta("colDelta")}</th>
            </tr>
          </thead>
          <tbody>
            {(all ? upsets : upsets.slice(0, TOP_UPSETS)).map((u, i) => (
              <tr key={u.id}>
                <td className="num">{i + 1}</td>
                <td>{u.round}</td>
                <td>{player(u.winner.white ? u.winner : u.loser, u)}</td>
                <td className="num center" style={{ whiteSpace: "nowrap", fontWeight: 600 }}>{getResultLabel(u.result)}</td>
                <td>{player(u.winner.white ? u.loser : u.winner, u)}</td>
                <td className="num right" style={{ fontWeight: 700 }}>{u.difference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {upsets.length > TOP_UPSETS && (
        <button type="button" className="bg-btn ghost sm print:hidden" style={{ marginTop: 12 }} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t("showTop", { count: TOP_UPSETS }) : t("showAll", { count: upsets.length })}
        </button>
      )}
      <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginTop: 10 }}>{t("note")}</p>
    </div>
  );
}
