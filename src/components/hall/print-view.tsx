"use client";

import { useGameFormat } from "@/components/match-format/game-format";
import { useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import type { PrintPairings, PrintStandings } from "@/lib/hall/load-print";
import { renderStageRoundLabel } from "@/lib/stages/round-label";
import { PrintSheets, type Paper } from "./print-sheets";
import { pairingTables, standingsTables } from "./print-tables";

export type PrintContent = { view: "pairings"; data: PrintPairings } | { view: "standings"; data: PrintStandings; categoryId: string | null };

/** The print preview: choose round, sorting and paper, then print the sheets below. */
export function PrintView({ tournamentName, content }: { tournamentName: string; content: PrintContent }) {
  const t = useTranslations("hall");
  const tc = useTranslations("common");
  const tk = useTranslations("kiosk");
  const tp = useTranslations("player");
  const ts = useTranslations("standings");
  const tt = useTranslations("team");
  const tl = useTranslations("leaguePublic");
  const tcl = useTranslations("clubs");
  const tPage = useTranslations("pagination");
  const tPrint = useTranslations("print");
  const tRoot = useTranslations();
  const locale = useLocale();
  const formatLabel = useGameFormat();
  const format = useFormatter();
  const router = useRouter();
  const pathname = usePathname();
  const [sort, setSort] = useState<"board" | "name">("board");
  const [paper, setPaper] = useState<Paper>("portrait");
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // The sheets carry the moment of printing, not of opening the preview.
    const stamp = () => flushSync(() => setNow(new Date()));
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, []);

  const { view, data } = content;
  const tables = useMemo(() => {
    const group = (name: string) => `${tc("group")} ${name}`;
    return content.view === "pairings"
      ? pairingTables(content.data.groups, sort, locale, {
          board: tc("board"),
          // A team list names the teams; "White" is a board's matter.
          white: content.data.team ? tc("home") : tc("white"),
          black: content.data.team ? tc("away") : tc("black"),
          points: tc("score"),
          result: content.data.matches ? t("matchResult") : tc("result"),
          bye: tk("bye"),
          name: tc("name"),
          colour: content.data.team ? "" : tp("color"),
          opponent: tp("opponent"),
          group,
        })
      : standingsTables(content.data, {
          rank: ts("rank"),
          name: tc("name"),
          club: tc("club"),
          elo: tcl("colElo"),
          rating: tc("rating"),
          averageRating: ts("avgRtg"),
          points: tc("score"),
          matchPoints: ts("mp"),
          gamePoints: ts("gp"),
          withdrawn: ts("withdrawn"),
          group,
        });
  }, [content, sort, locale, t, tc, tk, tp, ts, tcl]);

  const round = content.view === "pairings" && content.data.roundLabel ? renderStageRoundLabel(content.data.roundLabel, tRoot) : `${tc("round")} ${data.round}`;
  const subtitle =
    content.view === "pairings"
      ? `${[tk("viewPairings"), round, formatLabel(content.data.format ?? {})].filter(Boolean).join(" · ")}`
      : [`${tk("viewStandings")} ${tl("afterRoundShort", { round: data.round })}`, content.data.category].filter(Boolean).join(" · ");

  const open = (next: string) => {
    const query = new URLSearchParams({ view, round: next });
    if (content.view === "standings" && content.categoryId) query.set("category", content.categoryId);
    router.replace(`${pathname}?${query}`);
  };

  return (
    <div className="flex-1 pb-8 print:p-0" style={{ background: "var(--bg-rule)" }}>
      <div className="sticky top-0 z-10 mb-6 flex flex-wrap items-end gap-3 border-b p-3 print:hidden" style={{ background: "var(--bg-surface)" }} data-testid="print-toolbar">
        <label className="bg-field">
          <span className="bg-label">{tc("round")}</span>
          <select className="bg-select" value={data.round} onChange={(e) => open(e.target.value)}>
            {data.rounds.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        {view === "pairings" && (
          <label className="bg-field">
            <span className="bg-label">{t("sorting")}</span>
            <select className="bg-select" value={sort} onChange={(e) => setSort(e.target.value as "board" | "name")}>
              <option value="board">{tc("board")}</option>
              <option value="name">{tt("alphabetical")}</option>
            </select>
          </label>
        )}
        <label className="bg-field">
          <span className="bg-label">A4</span>
          <select className="bg-select" value={paper} onChange={(e) => setPaper(e.target.value as Paper)}>
            <option value="portrait">{t("portrait")}</option>
            <option value="landscape">{t("landscape")}</option>
          </select>
        </label>
        <button type="button" className="bg-btn" onClick={() => window.print()} data-testid="print-now">
          {tPrint("printShortLabel")}
        </button>
      </div>
      <div className="overflow-x-auto print:overflow-visible">
        <PrintSheets
          title={tournamentName}
          subtitle={subtitle}
          printedAt={t("printedAt", { date: format.dateTime(now, { dateStyle: "medium", timeStyle: "short", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }) })}
          pageLabel={(page, total) => tPage("pageOf", { page, totalPages: total })}
          tables={tables}
          paper={paper}
          dense={view === "standings"}
        />
      </div>
    </div>
  );
}
