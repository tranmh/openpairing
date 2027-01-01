"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";
import { clockAt, type ClockAction, type ClockAnswer } from "@/lib/hall/clock";
import { ClockFace } from "./clock-face";
import { useRoundClock } from "./use-round-clock";

export interface ClockRow {
  round: number;
  startsAt: string | null;
  graceMinutes: number;
}

/** "2026-05-01T09:30" in this device's time zone, for the date field. */
const localValue = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** The arbiter's side of the round clock: start and grace period of each round, move, pause, start now. */
export function ClockPanel({ tournamentId, rows, current }: { tournamentId: string; rows: ClockRow[]; current: number }) {
  const t = useTranslations("clock");
  const tc = useTranslations("common");
  const router = useRouter();
  const { clock, now, take } = useRoundClock(`/api/tournaments/${tournamentId}/clock`);
  const [round, setRound] = useState(current);
  const [edited, setEdited] = useState<{ startsAt: string; grace: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const row = rows.find((r) => r.round === round);
  const live = clock?.round === round ? clock : null;
  // The date of the round is written in this device's zone, known in the browser only.
  const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- as above
  useEffect(() => setReady(true), []);
  const startsAt = live?.startsAt ?? row?.startsAt ?? null;
  const value = edited ?? { startsAt: ready && startsAt ? localValue(startsAt) : "", grace: String(live?.graceMinutes ?? row?.graceMinutes ?? 0) };

  const send = async (action: ClockAction) => {
    setBusy(true);
    const sentAt = Date.now();
    try {
      const r = await apiFetch<ClockAnswer>(`/api/tournaments/${tournamentId}/clock`, { method: "POST", body: action });
      if (!r.ok) return void toast.error(r.error ?? tc("actionFailed"));
      take(r.data, sentAt, Date.now());
      if (action.action === "set") {
        toast.success(tc("saved"));
      }
      setEdited(null);
      router.refresh();
    } catch {
      toast.error(tc("networkError"));
    } finally {
      setBusy(false);
    }
  };
  const state = live && now !== null ? clockAt(live, now) : null;
  const button = (label: string, action: ClockAction, disabled = false) => (
    <button type="button" className="bg-btn ghost sm" disabled={busy || disabled} onClick={() => void send(action)}>
      {label}
    </button>
  );

  return (
    <details className="bg-panel print:hidden" data-testid="clock-panel" style={{ padding: "8px 14px", fontSize: "0.8125rem" }}>
      <summary style={{ cursor: "pointer" }}>
        <strong>{t("title")}</strong>{" "}
        {clock && now !== null && <ClockFace clock={clock} now={now} />}
      </summary>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end", marginTop: 10 }}>
        <label className="bg-field">
          <span className="bg-label">{tc("round")}</span>
          <select className="bg-select" value={round} onChange={(e) => { setRound(Number(e.target.value)); setEdited(null); }}>
            {rows.map((r) => (
              <option key={r.round} value={r.round}>{r.round}</option>
            ))}
          </select>
        </label>
        <label className="bg-field">
          <span className="bg-label">{t("start")}</span>
          <input type="datetime-local" className="bg-input" value={value.startsAt} onChange={(e) => setEdited({ ...value, startsAt: e.target.value })} />
        </label>
        <label className="bg-field" style={{ width: 130 }}>
          <span className="bg-label">{t("graceMinutes")}</span>
          <input type="number" min={0} max={240} className="bg-input" value={value.grace} onChange={(e) => setEdited({ ...value, grace: e.target.value })} />
        </label>
        <button
          type="button"
          className="bg-btn sm"
          disabled={busy || !value.startsAt || !/^\d{1,3}$/.test(value.grace) || Number(value.grace) > 240}
          onClick={() => void send({ action: "set", round, startsAt: new Date(value.startsAt).toISOString(), graceMinutes: Number(value.grace) })}
        >
          {tc("save")}
        </button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
        {button(t("startNow"), { action: "start", round })}
        {state?.paused ? button(t("resume"), { action: "resume", round }) : button(t("pause"), { action: "pause", round }, !state || state.phase === "expired")}
        {[-5, -1, 1, 5, 10].map((minutes) => (
          <span key={minutes}>{button(t("shift", { minutes: `${minutes > 0 ? "+" : "−"}${Math.abs(minutes)}` }), { action: "shift", round, minutes }, !startsAt)}</span>
        ))}
      </div>
      <p style={{ margin: "10px 0 0", color: "var(--bg-muted)" }}>{t("note")}</p>
    </details>
  );
}
