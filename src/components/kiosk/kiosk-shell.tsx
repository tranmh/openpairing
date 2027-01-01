"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { Toaster } from "sonner";
import type {
  KioskConfig,
  KioskView,
} from "@/lib/kiosk/parse-config";
import type {
  KioskCrosstableSnapshot,
  KioskKoBracketSnapshot,
  KioskLatestResultsSnapshot,
  KioskMatchDaySnapshot,
  KioskPairingsSnapshot,
  KioskStandingsSnapshot,
} from "@/lib/kiosk/snapshots";
import type { BroadcastSnapshot } from "@/lib/broadcast/snapshots";
import { isTeamTournament } from "@/lib/tournament-types";
import { KioskStandingsView } from "@/components/kiosk/views/standings-view";
import { KioskPairingsView } from "@/components/kiosk/views/pairings-view";
import { KioskLatestResultsView } from "@/components/kiosk/views/latest-results-view";
import { KioskCrosstableView } from "@/components/kiosk/views/crosstable-view";
import { KioskKoBracketView } from "@/components/kiosk/views/ko-bracket-view";
import { KioskExternalUrlView } from "@/components/kiosk/views/external-url-view";
import { KioskGamesView } from "@/components/kiosk/views/games-view";
import { KioskMatchDayView } from "@/components/kiosk/views/matchday-view";
import { KioskResultSubmitDialog } from "@/components/kiosk/result-submit-dialog";
import { apiFetch } from "@/lib/client/api-fetch";
import {
  clearReloadMarker,
  isKnownSnapshot,
  reloadOnceForUnknownSnapshot,
} from "@/components/kiosk/snapshot-variant";

export type KioskInitialSnapshots = {
  standings?: KioskStandingsSnapshot;
  pairings?: KioskPairingsSnapshot;
  latest?: KioskLatestResultsSnapshot;
  crosstable?: KioskCrosstableSnapshot;
  "team-standings"?: KioskStandingsSnapshot;
  "ko-bracket"?: KioskKoBracketSnapshot;
  games?: BroadcastSnapshot;
  matchday?: KioskMatchDaySnapshot;
};

type TournamentProps = {
  id: string;
  publicSlug: string | null;
  name: string;
  type: string;
  currentRoundNumber: number | null;
  chess960?: boolean;
  /** Online play: the games produce the results, the kiosk offers no submission. */
  onlinePlay?: boolean;
  /** Several games per Swiss round: entered by the arbiter only (`encounter/player-results.ts`). */
  encounters?: boolean;
};

function viewKey(v: KioskView): string {
  return v.kind === "builtin" ? v.token : `ext:${v.url}`;
}

function snapshotUrl(slugOrId: string, v: KioskView): string | null {
  if (v.kind === "external") return null;
  return `/api/public/tournaments/${slugOrId}/snapshot/${v.token}`;
}

function viewLabelKey(v: KioskView): string {
  if (v.kind === "external") return "viewExternal";
  switch (v.token) {
    case "standings":
      return "viewStandings";
    case "pairings":
      return "viewPairings";
    case "latest":
      return "viewLatest";
    case "crosstable":
      return "viewCrosstable";
    case "team-standings":
      return "viewTeamStandings";
    case "ko-bracket":
      return "viewKoBracket";
    case "games":
      return "viewGames";
    case "matchday":
      return "viewMatchDay";
  }
}

export function KioskShell({
  tournament,
  config,
  initialSnapshots,
}: {
  tournament: TournamentProps;
  config: KioskConfig;
  initialSnapshots: KioskInitialSnapshots;
}) {
  const t = useTranslations("kiosk");
  const t960 = useTranslations("chess960");
  const format = useFormat();
  const [snapshots, setSnapshots] = useState<Record<string, unknown>>(() => ({
    ...initialSnapshots,
  }));
  const [activeIndex, setActiveIndex] = useState(0);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [now, setNow] = useState(() => new Date().toISOString());
  const slugOrId = tournament.publicSlug ?? tournament.id;
  const reducedMotion = useReducedMotion();

  const activeView = config.views[activeIndex] ?? config.views[0];

  const refresh = useCallback(
    async (view: KioskView, signal: AbortSignal) => {
      const url = snapshotUrl(slugOrId, view);
      if (!url) return;
      try {
        const res = await apiFetch(url, { cache: "no-store", signal, errorBody: "skip" });
        if (!res.ok) return;
        const data = res.data;
        setSnapshots((prev) => ({ ...prev, [viewKey(view)]: data }));
      } catch {
        // Keep last good snapshot.
      }
    },
    [slugOrId],
  );

  // Single master timer drives both polling and (optional) rotation so the two
  // clocks can't drift apart and double the fetch rate. When rotation is on,
  // the tick rotates — that changes `activeView`, which re-runs this effect
  // and kicks an immediate refresh on the new view via the setTimeout(0)
  // below. When rotation is off, the tick refreshes the current view in
  // place. Either way: at most one fetch per `interval` seconds.
  useEffect(() => {
    const ctrl = new AbortController();
    const kick = setTimeout(
      () => void refresh(activeView, ctrl.signal),
      0,
    );
    const willRotate = config.rotate && config.views.length > 1;
    const id = setInterval(() => {
      if (willRotate) {
        setActiveIndex((i) => (i + 1) % config.views.length);
      } else {
        void refresh(activeView, ctrl.signal);
      }
    }, config.interval * 1000);
    return () => {
      clearTimeout(kick);
      clearInterval(id);
      ctrl.abort();
    };
  }, [
    activeView,
    config.interval,
    config.rotate,
    config.views.length,
    refresh,
  ]);

  // Clock tick (every minute is enough for the header time).
  useEffect(() => {
    if (!config.showHeader) return;
    const id = setInterval(() => setNow(new Date().toISOString()), 60_000);
    return () => clearInterval(id);
  }, [config.showHeader]);

  // A snapshot of a shape this bundle does not know (a later deploy added a
  // variant): a neutral notice instead of a crash, and one reload to fetch
  // the new bundle (review finding 4 of A12).
  const activeSnapshot =
    activeView.kind === "builtin" ? snapshots[activeView.token] : undefined;
  const unknownSnapshot =
    activeSnapshot !== undefined && !isKnownSnapshot(activeView, activeSnapshot);
  const knownSnapshot = activeSnapshot !== undefined && !unknownSnapshot;
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (unknownSnapshot) reloadOnceForUnknownSnapshot(window);
    else if (knownSnapshot) clearReloadMarker(window);
  }, [unknownSnapshot, knownSnapshot]);

  const canSubmit =
    config.submit && !isTeamTournament(tournament.type) && !tournament.onlinePlay && !tournament.encounters;

  const tabs = useMemo(
    () =>
      config.views.map((v, i) => ({
        key: viewKey(v),
        labelKey: viewLabelKey(v),
        i,
      })),
    [config.views],
  );

  return (
    <div className="bg" style={{ padding: 0, minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      {config.showHeader && (
        <header className="bg-kiosk-head">
          <div>
            <h1>{tournament.name}</h1>
            <div className="ksub">
              {tournament.chess960 && (
                <>{t960("badge")}{tournament.currentRoundNumber != null ? " \u00b7 " : ""}</>
              )}
              {tournament.currentRoundNumber != null && (
                <>
                  {t("round")} {tournament.currentRoundNumber}
                </>
              )}
              {config.title && (
                <>
                  {tournament.currentRoundNumber != null ? " · " : ""}
                  {config.title}
                </>
              )}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <div className="live">
              <span className="dot" />
              <span>LIVE · </span>
              <time dateTime={now} suppressHydrationWarning>
                {format.time(now)}
              </time>
            </div>
            {canSubmit && (
              <button
                type="button"
                onClick={() => setSubmitOpen(true)}
                className="bg-btn acc"
              >
                {t("submitResult")}
              </button>
            )}
          </div>
        </header>
      )}

      <div
        style={
          activeView.kind === "external"
            ? { flex: 1, overflow: "hidden", padding: 0, display: "flex" }
            : { flex: 1, overflowY: "auto", padding: "32px 40px" }
        }
        data-testid="kiosk-active-view"
        data-view-kind={activeView.kind}
        data-view-token={activeView.kind === "builtin" ? activeView.token : "external"}
        key={viewKey(activeView)}
      >
        <div
          style={
            reducedMotion
              ? { width: "100%" }
              : {
                  width: "100%",
                  animation: "kioskFadeIn 200ms ease-out",
                }
          }
        >
          {renderView(activeView, snapshots)}
        </div>
        <style>{`
          @keyframes kioskFadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
          }
          @media (prefers-reduced-motion: reduce) {
            * { animation: none !important; }
          }
        `}</style>
      </div>

      {!config.rotate && config.views.length > 1 && (
        <nav
          aria-label={t("viewSwitcher")}
          style={{
            display: "flex",
            gap: 8,
            padding: "12px 40px",
            borderTop: "1px solid var(--bg-rule)",
            background: "var(--bg-bg2)",
            overflowX: "auto",
          }}
        >
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveIndex(tab.i)}
              aria-current={tab.i === activeIndex ? "page" : undefined}
              className={tab.i === activeIndex ? "bg-btn acc" : "bg-btn ghost"}
              style={{ fontSize: "0.875rem" }}
            >
              {t(tab.labelKey)}
            </button>
          ))}
        </nav>
      )}

      <Toaster richColors position="top-right" />
      <KioskResultSubmitDialog
        slugOrId={slugOrId}
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
      />
    </div>
  );
}

function renderView(view: KioskView, snapshots: Record<string, unknown>) {
  if (view.kind === "external") {
    return <KioskExternalUrlView url={view.url} />;
  }
  const snap = snapshots[view.token];
  if (!snap) {
    return (
      <p style={{ fontSize: "1.375rem", color: "var(--bg-muted)" }}>…</p>
    );
  }
  if (!isKnownSnapshot(view, snap)) return <KioskReloadNotice />;
  switch (view.token) {
    case "standings":
    case "team-standings":
      return <KioskStandingsView snapshot={snap as KioskStandingsSnapshot} />;
    case "pairings":
      return <KioskPairingsView snapshot={snap as KioskPairingsSnapshot} />;
    case "latest":
      return (
        <KioskLatestResultsView snapshot={snap as KioskLatestResultsSnapshot} />
      );
    case "games":
      return <KioskGamesView snapshot={snap as BroadcastSnapshot} />;
    case "crosstable":
      return (
        <KioskCrosstableView snapshot={snap as KioskCrosstableSnapshot} />
      );
    case "ko-bracket":
      return <KioskKoBracketView snapshot={snap as KioskKoBracketSnapshot} />;
    case "matchday":
      return <KioskMatchDayView snapshot={snap as KioskMatchDaySnapshot} />;
  }
}

/** A snapshot this bundle cannot draw: ask for a reload (the shell tries one itself). */
function KioskReloadNotice() {
  const t = useTranslations("kiosk");
  return (
    <p
      role="status"
      data-testid="kiosk-reload-notice"
      style={{ fontSize: "1.375rem", color: "var(--bg-muted)" }}
    >
      {t("reloadNeeded")}
    </p>
  );
}



