"use client";

import { commonFormat } from "@/lib/hall/match-rows";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { apiFetch } from "@/lib/client/api-fetch";
import { COLUMN_GAP_EM, fixedEm, projectorLayout } from "@/lib/hall/projector-layout";
import { projectorRows } from "@/lib/hall/projector-rows";
import type { KioskPairingsSnapshot } from "@/lib/kiosk/types";
import { renderStageRoundLabel } from "@/lib/stages/round-label";
import { useGameFormat } from "@/components/match-format/game-format";
import { ClockFace } from "./clock-face";
import { useRoundClock } from "./use-round-clock";

const POLL_MS = 5_000;
/** Failed polls in a row before the screen says that it may be out of date. */
const FAILURES_SHOWN = 3;
const THEME_KEY = "openpairing.projector.theme";
const THEMES = {
  light: { background: "#ffffff", color: "#000000", rule: "#b5b5b5", band: "#ececec" },
  dark: { background: "#000000", color: "#ffffff", rule: "#4a4a4a", band: "#262626" },
} as const;
type Theme = keyof typeof THEMES;
/** The round clock: beside the pairings, alone on the screen, or not at all. */
const CLOCK_KEY = "openpairing.projector.clock";
const CLOCK_MODES = ["small", "full", "off"] as const;
type ClockMode = (typeof CLOCK_MODES)[number];
const FONT = "Arial, Helvetica, sans-serif";

const withNote = (row: { white: string; note?: string }) => (row.note ? `${row.white} ${row.note}` : row.white);

/** The names' widths in em, in the font of the page. */
function measure(names: string[]): number[] {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return names.map((n) => n.length * 0.55);
  context.font = `100px ${FONT}`;
  return names.map((n) => context.measureText(n).width / 100);
}

/**
 * Every pairing of the current round on one screen, as large as it fits
 * (`projectorLayout`), read again every few seconds. Nothing to edit; the
 * two display switches show while the mouse moves.
 */
export function Projector({ initial, snapshotUrl, clockUrl }: { initial: KioskPairingsSnapshot; snapshotUrl: string; clockUrl: string }) {
  const t = useTranslations("hall");
  const tc = useTranslations("common");
  const tk = useTranslations("kiosk");
  const tClock = useTranslations("clock");
  const tRoot = useTranslations();
  const locale = useLocale();
  const formatLabel = useGameFormat();
  const [snapshot, setSnapshot] = useState(initial);
  const [failures, setFailures] = useState(0);
  const [theme, setTheme] = useState<Theme>("light");
  const [controls, setControls] = useState(true);
  const [clockMode, setClockMode] = useState<ClockMode>("small");
  const { clock, now } = useRoundClock(clockUrl);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const abort = new AbortController();
    const poll = async () => {
      try {
        const r = await apiFetch<KioskPairingsSnapshot>(snapshotUrl, { cache: "no-store", signal: abort.signal });
        if (r.ok) setSnapshot(r.data);
        setFailures((n) => (r.ok ? 0 : n + 1));
      } catch {
        if (abort.signal.aborted) return;
        setFailures((n) => n + 1);
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [snapshotUrl]);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the stored choice is known in the browser only
      if (localStorage.getItem(THEME_KEY) === "dark") setTheme("dark");
      const stored = CLOCK_MODES.find((m) => m === localStorage.getItem(CLOCK_KEY));
      if (stored) setClockMode(stored);
    } catch {
      // No storage: the light design.
    }
    let hide = setTimeout(() => setControls(false), 6_000);
    const show = () => {
      setControls(true);
      clearTimeout(hide);
      hide = setTimeout(() => setControls(false), 3_000);
    };
    window.addEventListener("pointermove", show);
    window.addEventListener("keydown", show);
    return () => {
      clearTimeout(hide);
      window.removeEventListener("pointermove", show);
      window.removeEventListener("keydown", show);
    };
  }, []);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const read = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const separator = useMemo(() => new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === "decimal")?.value ?? ".", [locale]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the labels follow the locale, like `tc`
  const rows = useMemo(() => projectorRows(snapshot, separator, (name) => `${tc("group")} ${name}`, formatLabel), [snapshot, separator, tc]);
  const layout = useMemo(() => {
    if (!size) return null;
    const pairings = rows.filter((r) => r.kind === "pairing");
    // A score of several games ("1,5:0,5") needs more room than "1:0".
    const scores = snapshot.variant === "team" || pairings.some((r) => (r.result?.length ?? 0) > 3);
    const fixed = fixedEm(Math.max(0, ...pairings.map((r) => r.board)), scores);
    const names = measure(pairings.flatMap((r) => (r.black === null ? [r.white] : [withNote(r), r.black])));
    return { ...projectorLayout(rows.length, names, fixed, size.width, size.height), fixed };
  }, [rows, size, snapshot.variant]);

  const colours = THEMES[theme];
  const round =
    snapshot.variant === "empty" ? "" : snapshot.stageRoundLabel ? renderStageRoundLabel(snapshot.stageRoundLabel, tRoot) : `${tc("round")} ${snapshot.round}`;
  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // The choice then lasts until the window is closed.
    }
  };
  const nextClockMode = CLOCK_MODES[(CLOCK_MODES.indexOf(clockMode) + 1) % CLOCK_MODES.length];
  const switchClock = () => {
    setClockMode(nextClockMode);
    try {
      localStorage.setItem(CLOCK_KEY, nextClockMode);
    } catch {
      // As the design.
    }
  };
  const cut: React.CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 };
  const button: React.CSSProperties = { border: `1px solid ${colours.color}`, background: colours.background, color: colours.color, padding: "4px 12px", fontSize: 14 };

  return (
    <div
      data-testid="projector"
      data-theme={theme}
      style={{ position: "fixed", inset: 0, zIndex: 50, display: "flex", flexDirection: "column", gap: "1.2vh", padding: "1.4vh 1.4vw", background: colours.background, color: colours.color, fontFamily: FONT, cursor: controls ? undefined : "none" }}
    >
      <header style={{ display: "flex", alignItems: "baseline", gap: "2vw", flex: "none", fontSize: "4.4vh", lineHeight: 1.2, fontWeight: 700 }}>
        <h1 style={{ ...cut, flex: 1 }}>{snapshot.tournamentName}</h1>
        {failures >= FAILURES_SHOWN && (
          <span role="status" style={{ fontSize: "2.4vh", fontWeight: 400, whiteSpace: "nowrap" }}>
            ⚠ {t("connectionLost")}
          </span>
        )}
        {clock && now !== null && clockMode === "small" && <ClockFace clock={clock} now={now} />}
        <span style={{ whiteSpace: "nowrap" }}>{[round, formatLabel(commonFormat(snapshot) ?? {})].filter(Boolean).join(" · ")}</span>
      </header>
      <div ref={area} style={{ flex: 1, minHeight: 0, minWidth: 0, borderTop: `2px solid ${colours.color}`, position: "relative" }}>
        {rows.length === 0 && <p style={{ padding: "4vh 0", fontSize: "4vh" }}>{tk("noPairingsYet")}</p>}
        {layout && rows.length > 0 && (
          <div
            data-testid="projector-grid"
            data-columns={layout.columns}
            data-font-size={layout.fontSize}
            style={{
              position: "absolute",
              inset: 0,
              display: "grid",
              gridAutoFlow: "column",
              gridTemplateRows: `repeat(${layout.rows}, minmax(0, 1fr))`,
              gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
              columnGap: `${COLUMN_GAP_EM}em`,
              fontSize: layout.fontSize,
              lineHeight: 1.2,
            }}
          >
            {rows.map((r) =>
              r.kind === "group" ? (
                <div key={r.id} style={{ display: "flex", alignItems: "center", fontWeight: 700, background: colours.band, padding: "0 0.4em", borderBottom: `1px solid ${colours.rule}` }}>
                  <span style={cut}>{r.name}</span>
                </div>
              ) : (
                <div
                  key={r.id}
                  data-testid="projector-row"
                  style={{ display: "grid", gridTemplateColumns: `${layout.fixed.board}em minmax(0, 1fr) ${layout.fixed.result}em minmax(0, 1fr)`, alignItems: "center", borderBottom: `1px solid ${colours.rule}`, minHeight: 0 }}
                >
                  <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{r.black === null ? "" : r.board}</span>
                  <span style={cut}>
                    {r.white}
                    {r.note && <small style={{ fontSize: "0.7em", fontWeight: 400 }}> {r.note}</small>}
                  </span>
                  <span style={{ textAlign: "center", fontWeight: 700, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{r.black === null ? "" : (r.result ?? "–")}</span>
                  <span style={r.black === null ? { ...cut, fontStyle: "italic" } : cut}>{r.black ?? tk("bye")}</span>
                </div>
              ),
            )}
          </div>
        )}
      </div>
      {clock && now !== null && clockMode === "full" && <ClockFace clock={clock} now={now} full />}
      <div
        data-testid="projector-controls"
        style={{ position: "absolute", insetInlineEnd: "1.4vw", bottom: "1.4vh", display: "flex", gap: 8, opacity: controls ? 1 : 0, pointerEvents: controls ? "auto" : "none", transition: "opacity 0.2s" }}
      >
        {clock && (
          <button type="button" style={button} onClick={switchClock} data-testid="projector-clock">
            {tClock(`mode.${nextClockMode}`)}
          </button>
        )}
        <button type="button" style={button} onClick={toggleTheme}>
          {t(theme === "light" ? "dark" : "light")}
        </button>
        <button type="button" style={button} onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>
          {t("fullscreen")}
        </button>
      </div>
    </div>
  );
}
