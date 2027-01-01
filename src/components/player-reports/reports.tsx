"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Clock, LogOut, UserX } from "lucide-react";
import { toast } from "sonner";
import { useFormat } from "@/i18n/use-format";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { setPlayerActive } from "@/components/tournament/player-table-api";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/client/api-fetch";
import { RESULT_OPTIONS } from "@/lib/pairing/result-display";
import { forfeitOf, type DecisionResult, type ReportDecision, type ReportKind } from "@/lib/player-reports/rules";
import type { ArbiterReport } from "@/lib/player-reports/store";

interface Reports {
  open: ArbiterReport[];
  handled: ArbiterReport[];
}

const Context = createContext<{ reports: Reports; show: (report: ArbiterReport) => void } | null>(null);
const ICONS: Record<ReportKind, typeof Clock> = { LATE: Clock, CANCEL: UserX, WITHDRAW: LogOut };

/** The open reports, for marks elsewhere (the hall plan). */
export const useOpenReports = (): ArbiterReport[] => useContext(Context)?.reports.open ?? [];

/**
 * Around the pages where the arbiter runs a round: the players' reports,
 * read again whenever the server says that something changed.
 */
export function PlayerReports({ tournamentId, children }: { tournamentId: string; children: ReactNode }) {
  const [reports, setReports] = useState<Reports>({ open: [], handled: [] });
  const [shown, setShown] = useState<string | null>(null);
  const url = `/api/tournaments/${tournamentId}/player-reports`;

  useEffect(() => {
    let gone = false;
    const read = () =>
      void apiFetch<Reports>(url, { cache: "no-store", errorBody: "skip" })
        .then((r) => !gone && r.ok && setReports(r.data))
        .catch(() => undefined);
    read();
    const source = typeof EventSource === "undefined" ? null : new EventSource(`${url}/stream`);
    source?.addEventListener("changed", read);
    // After a cut the browser connects again: what happened meanwhile is read then.
    source?.addEventListener("open", read);
    const timer = setInterval(read, 20_000);
    return () => {
      gone = true;
      source?.close();
      clearInterval(timer);
    };
  }, [url]);

  const report = [...reports.open, ...reports.handled].find((r) => r.id === shown);
  return (
    <Context.Provider value={{ reports, show: (r) => setShown(r.id) }}>
      {children}
      <Dialog open={report !== undefined} onOpenChange={(open) => !open && setShown(null)}>
        {report && <ReportDialog key={report.id} tournamentId={tournamentId} report={report} done={(next) => { setReports(next); setShown(null); }} />}
      </Dialog>
    </Context.Provider>
  );
}

function useReportText() {
  const t = useTranslations("playerReports");
  return (r: Pick<ArbiterReport, "kind" | "minutes">) => (r.kind === "LATE" ? t("late", { minutes: r.minutes ?? 0 }) : t(r.kind === "CANCEL" ? "cancelled" : "withdrawn"));
}

/** Beside a player's name: what they reported, a click opens it. */
export function ReportMarks({ playerId }: { playerId: string }) {
  const context = useContext(Context);
  const text = useReportText();
  const own = context?.reports.open.filter((r) => r.player.id === playerId) ?? [];
  if (!context || own.length === 0) return null;
  return (
    <>
      {own.map((r) => {
        const Icon = ICONS[r.kind];
        return (
          <button key={r.id} type="button" className="report-mark print:hidden" data-testid="report-mark" onClick={() => context.show(r)}>
            <Icon size={13} aria-hidden="true" /> {text(r)}
          </button>
        );
      })}
    </>
  );
}

/** Every open report above the lists, the handled ones below them. */
export function ReportPanel() {
  const t = useTranslations("playerReports");
  const text = useReportText();
  const format = useFormat();
  const context = useContext(Context);
  const { open, handled } = context?.reports ?? { open: [], handled: [] };
  const list = (reports: ArbiterReport[]) => (
    <ul style={{ margin: "6px 0 0", padding: 0, listStyle: "none", display: "grid", gap: 6 }}>
      {reports.map((r) => (
        <li key={r.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "baseline" }}>
          <strong>{r.player.name}</strong>
          <span>{text(r)}</span>
          {r.game && <span style={{ color: "var(--bg-muted)" }}>{t("against", { round: r.round ?? 0, opponent: r.game.opponent })}</span>}
          <span style={{ color: "var(--bg-muted)" }}>{format.time(r.createdAt)}</span>
          <button type="button" className="bg-btn ghost sm" onClick={() => context?.show(r)}>{t("open")}</button>
        </li>
      ))}
    </ul>
  );
  return (
    <div aria-live="polite" className="print:hidden">
      {open.length > 0 && (
        <section className="bg-panel warn" data-testid="report-panel" style={{ padding: "10px 14px", fontSize: "0.8125rem" }}>
          <strong>{t("title", { count: open.length })}</strong>
          {list(open)}
        </section>
      )}
      {handled.length > 0 && (
        <details style={{ fontSize: "0.8125rem", marginTop: 6 }}>
          <summary style={{ cursor: "pointer" }}>{t("handled", { count: handled.length })}</summary>
          {list(handled)}
        </details>
      )}
    </div>
  );
}

function ReportDialog({ tournamentId, report, done }: { tournamentId: string; report: ArbiterReport; done: (next: Reports) => void }) {
  const t = useTranslations("playerReports");
  const tc = useTranslations("common");
  const text = useReportText();
  const router = useRouter();
  const blocked = useBlockedAction();
  const { game } = report;
  const needsDecision = report.status === "OPEN" && report.kind !== "LATE" && game !== null && !game.decided && !game.encounter;
  const [result, setResult] = useState<DecisionResult | "">(report.kind === "CANCEL" && game ? forfeitOf(game.playerIsWhite) : "");
  const failed = (r: { error?: string }) => void toast.error(r.error ?? tc("actionFailed"));

  const decide = (body: ReportDecision) =>
    blocked.run((acks) => apiFetch<Reports, BlockErrorBody>(`/api/tournaments/${tournamentId}/player-reports/${report.id}${acks.length > 0 ? `?ack=${acks.join(",")}` : ""}`, { method: "PATCH", body }), {
      onSuccess: (next) => {
        done(next);
        router.refresh();
      },
      onError: failed,
    });
  const undo = () =>
    report.kind === "WITHDRAW"
      ? blocked.run((acks) => setPlayerActive(tournamentId, report.player.id, true, { acknowledge: acks }), { onSuccess: () => decide({ action: "undo" }), onError: failed })
      : decide({ action: "undo" });
  const guard = (run: () => Promise<void>) => () => void run().catch(() => toast.error(tc("networkError")));
  const [white, black] = game ? (game.playerIsWhite ? [report.player.name, game.opponent] : [game.opponent, report.player.name]) : ["", ""];

  return (
    <DialogContent data-testid="report-dialog">
      <DialogHeader>
        <DialogTitle>{report.player.name}: {text(report)}</DialogTitle>
      </DialogHeader>
      {report.reason && <p style={{ margin: 0 }}><strong>{t("reason")}:</strong> {report.reason}</p>}
      {report.kind === "WITHDRAW" && <p style={{ margin: 0 }}>{t("withdrawNote")}</p>}
      {report.kind === "LATE" && <p style={{ margin: 0 }}>{t("lateNote")}</p>}
      {game?.encounter && !game.decided && report.kind !== "LATE" && <p style={{ margin: 0 }}>{t("encounterNote")}</p>}
      {needsDecision && (
        <label className="bg-field">
          <span className="bg-label">{t("resultOf", { white, black })}</span>
          <select className="bg-select" value={result} onChange={(e) => setResult(e.target.value as DecisionResult | "")} data-testid="report-result">
            {report.kind === "WITHDRAW" && <option value="">{t("playsOn")}</option>}
            {RESULT_OPTIONS.filter((o) => o.value !== "NOT_PLAYED").map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }}>
        {report.kind !== "LATE" && <button type="button" className="bg-btn ghost sm" onClick={guard(undo)}>{t(report.kind === "WITHDRAW" ? "reinstate" : "undo")}</button>}
        {report.status === "OPEN" && (
          <button type="button" className="bg-btn sm" data-testid="report-confirm" onClick={guard(() => decide({ action: "confirm", ...(needsDecision && result ? { result } : {}) }))}>
            {report.kind === "LATE" ? t("settled") : tc("confirm")}
          </button>
        )}
      </div>
      <BlockedActionDialog block={blocked.offer?.block ?? null} working={blocked.working} onAccept={() => void blocked.accept()} onCancel={blocked.dismiss} onWorkaround={blocked.dismiss} actionIds={[]} />
    </DialogContent>
  );
}
