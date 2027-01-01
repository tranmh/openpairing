"use client";

import { useTranslations } from "next-intl";
import { clockAt, clockText, type RoundClock } from "@/lib/hall/clock";

/** Colours of each phase; the words above the time say the same. */
const COLOURS = {
  before: { background: "#0b4f2f", color: "#ffffff" },
  grace: { background: "#ffc400", color: "#000000" },
  expired: { background: "#a3140a", color: "#ffffff" },
} as const;

export function useClockWords() {
  const t = useTranslations("clock");
  return (clock: RoundClock, now: number) => {
    const state = clockAt(clock, now);
    return { ...state, title: state.phase === "before" ? t("startsIn", { round: clock.round }) : t(state.phase), time: state.phase === "expired" ? null : clockText(state.seconds), pausedText: state.paused && state.phase !== "expired" ? t("paused") : null };
  };
}

/** The countdown to the round, then the grace period. `full`: fills its box; else one line. */
export function ClockFace({ clock, now, full = false }: { clock: RoundClock; now: number; full?: boolean }) {
  const words = useClockWords()(clock, now);
  const t = useTranslations("clock");
  const colours = COLOURS[words.phase];
  if (!full) {
    return (
      <span data-testid="clock" data-phase={words.phase} style={{ ...colours, display: "inline-flex", alignItems: "baseline", gap: "0.5em", padding: "0 0.5em", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
        <span style={{ fontSize: "0.6em", fontWeight: 400 }}>{words.pausedText ? `${words.title} (${words.pausedText})` : words.title}</span>
        {words.time !== null && <span data-testid="clock-time">{words.time}</span>}
      </span>
    );
  }
  return (
    <div data-testid="clock" data-phase={words.phase} style={{ ...colours, position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "2vh", textAlign: "center", fontWeight: 700 }}>
      <div style={{ fontSize: words.time === null ? "min(16vh, 9vw)" : "min(9vh, 6vw)", lineHeight: 1.15 }}>{words.title}</div>
      {words.time !== null && (
        <div data-testid="clock-time" style={{ fontSize: words.time.length > 5 ? "min(42vh, 21vw)" : "min(52vh, 30vw)", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
          {words.time}
        </div>
      )}
      {words.pausedText && <div style={{ fontSize: "min(7vh, 5vw)" }}>{words.pausedText}</div>}
      {words.phase !== "before" && <div style={{ fontSize: "min(4vh, 3vw)", fontWeight: 400 }}>{t("roundGrace", { round: clock.round, minutes: clock.graceMinutes })}</div>}
    </div>
  );
}
