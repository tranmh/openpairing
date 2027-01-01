"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useFormat } from "@/i18n/use-format";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/client/api-fetch";
import type { TablePlace } from "@/lib/hall/plan";
import type { MyRound as MyRoundData, MyRoundPlayer } from "@/lib/player-reports/my-round";
import { exceedsGrace, LATE_CHOICES, type PlayerReportInput } from "@/lib/player-reports/rules";

const POLL_MS = 5_000;

/** The visitor's own players in the current round, read again every few seconds and when the page comes back into view. */
export function useMyRound(slugOrId: string) {
  const [data, setData] = useState<MyRoundData | null>(null);
  const url = `/api/public/tournaments/${slugOrId}/my-round`;
  const busy = useRef(false);
  const read = useCallback(async () => {
    if (busy.current || document.visibilityState !== "visible") return;
    try {
      const r = await apiFetch<MyRoundData>(url, { cache: "no-store", errorBody: "skip" });
      if (r.ok && !busy.current) setData(r.data);
    } catch {
      // The next round of reading tries again.
    }
  }, [url]);
  useEffect(() => {
    const first = setTimeout(read, 0);
    const timer = setInterval(read, POLL_MS);
    document.addEventListener("visibilitychange", read);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [read]);
  const report = async (body: PlayerReportInput): Promise<{ ok: boolean; error?: string }> => {
    busy.current = true;
    try {
      const r = await apiFetch<MyRoundData>(url, { method: "POST", body });
      if (r.ok) setData(r.data);
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    } catch {
      return { ok: false };
    } finally {
      busy.current = false;
    }
  };
  return { data, report };
}

export function PlaceText({ place }: { place: TablePlace }) {
  const t = useTranslations("hallPlan");
  return <>{t("place", { room: place.room, across: t(`across.${place.across}`), down: t(`down.${place.down}`) })}</>;
}

/** "My round": board and place, the opponent's delay, and the player's three reports. Nothing for a visitor who plays no game here. */
export function MyRound({ slugOrId, onWithdrawn, only }: { slugOrId: string; onWithdrawn?: () => void; only?: string | null }) {
  return <MyRoundCards {...useMyRound(slugOrId)} slugOrId={slugOrId} onWithdrawn={onWithdrawn} only={only} />;
}

export function MyRoundCards({ data, report, slugOrId, onWithdrawn, only }: ReturnType<typeof useMyRound> & { slugOrId: string; onWithdrawn?: () => void; only?: string | null }) {
  const players = (data?.players ?? []).filter((p) => !only || p.id === only);
  if (players.length === 0) return null;
  return (
    <>
      {players.map((p) => (
        <OwnRound key={p.id} slugOrId={slugOrId} dwz={data?.ratedNational === true} player={p} report={report} onWithdrawn={onWithdrawn} />
      ))}
    </>
  );
}

type Asking = "LATE" | "CANCEL" | "WITHDRAW" | null;

function OwnRound({ slugOrId, dwz, player, report, onWithdrawn }: { slugOrId: string; dwz: boolean; player: MyRoundPlayer; report: (body: PlayerReportInput) => Promise<{ ok: boolean; error?: string }>; onWithdrawn?: () => void }) {
  const t = useTranslations("myRound");
  const tc = useTranslations("common");
  const format = useFormat();
  const [asking, setAsking] = useState<Asking>(null);
  const [minutes, setMinutes] = useState<string>("10");
  const [own, setOwn] = useState(false);
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const { game } = player;
  const playing = game !== null && game.opponent !== null && !game.decided;
  const late = Number(minutes);
  const lateValid = /^\d{1,3}$/.test(minutes) && late >= 1 && late <= 240;

  const send = async () => {
    if (!asking) return;
    const base = { playerId: player.id, reason: reason.trim() || undefined };
    setSending(true);
    const r = await report(
      asking === "WITHDRAW" ? { kind: asking, confirmed: true, ...base } : asking === "CANCEL" ? { kind: asking, gameId: game!.id, confirmed: true, ...base } : { kind: asking, gameId: game!.id, minutes: late, ...base },
    );
    setSending(false);
    if (!r.ok) return void toast.error(r.error ?? tc("actionFailed"));
    toast.success(t("sent"));
    setAsking(null);
    setReason("");
    if (asking === "WITHDRAW") onWithdrawn?.();
  };

  return (
    <section className="bg-form-card" data-testid="my-round">
      <h2 style={{ marginBottom: 8 }}>{t("title", { name: player.name })}</h2>
      {player.withdrawn && <p style={{ margin: "0 0 8px" }} data-testid="my-withdrawn">{t("withdrawn")}</p>}
      {!game && !player.withdrawn && <p style={{ margin: 0 }}>{t("noGame")}</p>}
      {game && game.opponent === null && <p style={{ margin: 0 }}>{t("bye", { round: game.round })}</p>}
      {game && game.opponent !== null && (
        <>
          <p style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700 }} data-testid="my-table">
            {game.table !== null ? t("table", { round: game.round, table: game.table }) : `${tc("round")} ${game.round}`}
          </p>
          <p style={{ margin: "2px 0 0" }}>
            {t(game.white ? "white" : "black", { opponent: game.opponent })}
            {game.place && <><br /><PlaceText place={game.place} /></>}
            {game.clock && <><br />{t("start", { time: format.time(game.clock.startsAt), minutes: game.clock.graceMinutes })}</>}
          </p>
          {game.opponentLate !== null && <p className="bg-panel warn" style={{ margin: "8px 0 0", padding: "8px 12px" }} data-testid="opponent-late">{t("opponentLate", { minutes: game.opponentLate })}</p>}
          {game.late !== null && <p style={{ margin: "8px 0 0" }}>{t("youAreLate", { minutes: game.late })}</p>}
          {game.cancelled && <p style={{ margin: "8px 0 0" }}>{t("youCancelled")}</p>}
        </>
      )}
      <p style={{ margin: "10px 0 0", display: "flex", flexWrap: "wrap", gap: 16 }}>
        <Link href={`/public/tournaments/${slugOrId}/score-sheet`} style={{ textDecoration: "underline" }}>{t("scoreSheet")}</Link>
        {dwz && <Link href={`/public/tournaments/${slugOrId}/dwz?player=${player.id}`} style={{ textDecoration: "underline" }}>{t("dwz")}</Link>}
      </p>
      {!player.withdrawn && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
          {playing && !game.cancelled && (
            <>
              <button type="button" className="bg-btn ghost" onClick={() => setAsking("LATE")}>{t("late")}</button>
              <button type="button" className="bg-btn ghost" onClick={() => setAsking("CANCEL")}>{t("cancel")}</button>
            </>
          )}
          {player.mayWithdraw && <button type="button" className="bg-btn ghost" style={{ color: "var(--bg-err)", borderColor: "var(--bg-err)" }} onClick={() => setAsking("WITHDRAW")}>{t("withdraw")}</button>}
        </div>
      )}
      <Dialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        {asking && (
          <DialogContent data-testid="my-report-dialog">
            <DialogHeader>
              <DialogTitle>{t(asking === "LATE" ? "late" : asking === "CANCEL" ? "cancelAsk" : "withdrawAsk")}</DialogTitle>
            </DialogHeader>
            {asking === "LATE" && (
              <>
                <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
                  <legend style={{ marginBottom: 6 }}>{t("lateBy")}</legend>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                    {LATE_CHOICES.map((m) => (
                      <label key={m} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                        <input type="radio" name="late" checked={!own && minutes === String(m)} onChange={() => { setOwn(false); setMinutes(String(m)); }} /> {t("minutes", { minutes: m })}
                      </label>
                    ))}
                    <label style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      <input type="radio" name="late" checked={own} onChange={() => setOwn(true)} /> {t("other")}
                    </label>
                    {own && <input type="number" min={1} max={240} className="bg-input" style={{ width: 90 }} aria-label={t("lateBy")} value={minutes} onChange={(e) => setMinutes(e.target.value)} />}
                  </div>
                </fieldset>
                {lateValid && exceedsGrace(late, game?.clock?.graceMinutes ?? null) && <p role="alert" className="bg-panel warn" style={{ margin: 0, padding: "8px 12px" }} data-testid="late-warning">{t("graceWarning", { minutes: game!.clock!.graceMinutes })}</p>}
              </>
            )}
            {asking === "CANCEL" && <p style={{ margin: 0 }}>{t("cancelNote")}</p>}
            {asking === "WITHDRAW" && <p style={{ margin: 0 }}>{t("withdrawNote")}</p>}
            <label className="bg-field">
              <span className="bg-label">{t("reason")}</span>
              <textarea className="bg-textarea" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="bg-btn ghost sm" onClick={() => setAsking(null)}>{tc("back")}</button>
              <button type="button" className={`bg-btn sm ${asking === "LATE" ? "" : "danger"}`} disabled={sending || (asking === "LATE" && !lateValid)} onClick={() => void send()} data-testid="my-report-send">
                {t(asking === "LATE" ? "send" : asking === "CANCEL" ? "cancelConfirm" : "withdrawConfirm")}
              </button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
