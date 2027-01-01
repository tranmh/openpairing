"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp } from "lucide-react";
import { toast } from "sonner";
import { useFormat } from "@/i18n/use-format";
import { apiFetch } from "@/lib/client/api-fetch";

export interface WaitlistEntry {
  id: string;
  name: string;
  club: string | null;
}
export interface WaitlistHistoryEntry {
  id: string;
  name: string;
  kind: "JOINED" | "PROMOTED" | "PROMOTED_BY_STAFF" | "MOVED" | "LEFT" | "MAIL_FAILED";
  actor: string | null;
  at: string;
}

/** The waiting list on the registrations page: its order, letting somebody in, and what happened. */
export function WaitlistPanel({ tournamentId, entries, history, free, automatic }: { tournamentId: string; entries: readonly WaitlistEntry[]; history: readonly WaitlistHistoryEntry[]; free: number; automatic: boolean }) {
  const t = useTranslations("waitlist");
  const tc = useTranslations("common");
  const format = useFormat();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function send(body: object, done: string) {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/tournaments/${tournamentId}/waitlist`, { method: "POST", body, errorBody: "lenient" });
      if (res.ok) toast.success(done);
      else toast.error(res.error || tc("actionFailed"));
      router.refresh();
    } catch {
      toast.error(tc("actionFailed"));
    } finally {
      setBusy(false);
    }
  }
  const move = (i: number, by: 1 | -1) => {
    const ids = entries.map((e) => e.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    void send({ action: "order", ids }, t("orderSaved"));
  };

  return (
    <section data-testid="waitlist" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 className="bg-h2">
        {t("title")} <span className="count">{entries.length}</span>
      </h2>
      <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>
        {t(automatic ? "automatic" : "manual")} {t("free", { count: free })}
      </p>
      {entries.length > 0 && (
        <ol style={{ listStyle: "none", margin: 0, padding: 0, border: "1px solid var(--bg-rule)" }}>
          {entries.map((e, i) => (
            <li key={e.id} data-testid={`waiting-${i + 1}`} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "8px 12px", borderTop: i > 0 ? "1px solid var(--bg-rule)" : undefined }}>
              <span className="mono" style={{ minWidth: 28 }}>{i + 1}.</span>
              <span style={{ flex: "1 1 160px", fontWeight: 500, overflowWrap: "anywhere" }}>
                {e.name}
                {e.club && <span style={{ fontWeight: 400, color: "var(--bg-muted)" }}> ({e.club})</span>}
              </span>
              <button type="button" className="bg-btn ghost sm" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={t("moveUp", { name: e.name })}>
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
              <button type="button" className="bg-btn ghost sm" disabled={busy || i === entries.length - 1} onClick={() => move(i, 1)} aria-label={t("moveDown", { name: e.name })}>
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </button>
              <button type="button" className="bg-btn acc sm" disabled={busy || free <= 0} onClick={() => void send({ action: "promote", registrationId: e.id }, t("promoted", { name: e.name }))} aria-label={`${t("promote")}: ${e.name}`}>
                {t("promote")}
              </button>
            </li>
          ))}
        </ol>
      )}
      {history.length > 0 && (
        <details>
          <summary style={{ cursor: "pointer", fontSize: "0.8125rem" }}>{t("history")}</summary>
          <ul data-testid="waitlist-history" style={{ margin: "8px 0 0", paddingInlineStart: 18, fontSize: "0.8125rem" }}>
            {history.map((h) => (
              <li key={h.id} style={h.kind === "MAIL_FAILED" ? { color: "var(--bg-err)" } : undefined}>
                {format.dateTime(h.at)}: {t(`event.${h.kind}`, { name: h.name, actor: h.actor ?? "" })}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
