"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useFormat } from "@/i18n/use-format";
import { apiFetch } from "@/lib/client/api-fetch";
import type { FeeRow } from "@/lib/fees/load";
import { FeeReasonText, useMoney } from "@/components/fees/fee-text";

const TAG = { PAID: "ok", UNPAID: "warn", REFUNDED: "muted", WAIVED: "muted" } as const;
const FILTERS = ["ALL", "UNPAID", "PAID", "REFUNDED", "WAIVED"] as const;

/** Each player's fee, whether it is paid, and the receipts. */
export function FeeTable({ tournamentId, rows, currency }: { tournamentId: string; rows: readonly FeeRow[]; currency: string }) {
  const t = useTranslations("fees");
  const tc = useTranslations("common");
  const format = useFormat();
  const money = useMoney(currency);
  const router = useRouter();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("ALL");
  const [busy, setBusy] = useState<string | null>(null);

  async function act(row: FeeRow, body: object) {
    setBusy(row.id);
    try {
      const res = await apiFetch<{ receipt: "issued" | "noOrganizer" | null }>(`/api/tournaments/${tournamentId}/fees/${row.id}`, { method: "PATCH", body, errorBody: "lenient" });
      if (!res.ok) toast.error(res.error || tc("actionFailed"));
      else if (res.data.receipt === "noOrganizer") toast.warning(t("organizerMissing"));
      else toast.success(t(res.data.receipt === "issued" ? "receiptIssued" : "saved"));
      router.refresh();
    } catch {
      toast.error(tc("actionFailed"));
    } finally {
      setBusy(null);
    }
  }

  const shown = rows.filter((r) => filter === "ALL" || r.status === filter);
  return (
    <div className="space-y-4">
      <div className="bg-toolbar print:hidden" style={{ marginBottom: 0 }}>
        {FILTERS.map((f) => (
          <button key={f} type="button" className={`bg-chip${filter === f ? " on" : ""}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === "ALL" ? t("all") : t(`status.${f}`)} <span className="n">{f === "ALL" ? rows.length : rows.filter((r) => r.status === f).length}</span>
          </button>
        ))}
      </div>
      <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
        <table className="bg-table" data-testid="fee-table">
          <thead>
            <tr>
              <th>{tc("name")}</th>
              <th className="right">{t("receipt.amount")}</th>
              <th>{t("receipt.tier")}</th>
              <th className="center">{tc("status")}</th>
              <th>{t("receipts")}</th>
              <th className="right print:hidden">{tc("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} data-testid={`fee-${r.name}`} className={r.active ? undefined : "row-withdrawn"}>
                <td style={{ fontWeight: 500 }}>{r.name}</td>
                <td className="num right">{r.fee ? money(r.fee.amount) : "—"}</td>
                <td>{r.fee ? <FeeReasonText reason={r.fee.reason} /> : "—"}</td>
                <td className="center">
                  <span className={`bg-tag ${TAG[r.status]}`}>{t(`status.${r.status}`)}</span>
                  {r.status === "PAID" && r.method && r.paidAt && (
                    <div style={{ fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
                      {t(`method.${r.method}`)}, {format.date(r.paidAt)}
                    </div>
                  )}
                </td>
                <td>
                  {r.receipts.map((x) => (
                    <div key={x.id}>
                      <a href={`/api/tournaments/${tournamentId}/receipts/${x.id}`} target="_blank" rel="noreferrer" style={{ textDecoration: "underline", whiteSpace: "nowrap" }}>
                        {x.cancels ? `${t("receipt.cancellation")} ${x.number}` : x.number}
                      </a>
                    </div>
                  ))}
                </td>
                <td className="right print:hidden">
                  {r.fee && (
                    <div style={{ display: "inline-flex", flexWrap: "wrap", gap: 4, justifyContent: "flex-end" }}>
                      {(["CASH", "TRANSFER"] as const)
                        .filter((m) => r.status !== "WAIVED" && !(r.status === "PAID" && r.method === m))
                        .map((m) => (
                          <button key={m} type="button" className={`bg-btn sm${r.status === "PAID" ? " ghost" : ""}`} disabled={busy !== null} onClick={() => void act(r, { action: "paid", method: m })} aria-label={`${r.name}: ${t(`paid.${m}`)}`}>
                            {t(`paid.${m}`)}
                          </button>
                        ))}
                      {r.status === "PAID" && (
                        <>
                          {r.method && (
                            <button type="button" className="bg-btn ghost sm" disabled={busy !== null} onClick={() => void act(r, { action: "receipt" })} aria-label={`${r.name}: ${t("newReceipt")}`}>
                              {t("newReceipt")}
                            </button>
                          )}
                          <button type="button" className="bg-btn ghost sm" disabled={busy !== null} onClick={() => void act(r, { action: "refunded" })} aria-label={`${r.name}: ${t("refund")}`}>
                            {t("refund")}
                          </button>
                        </>
                      )}
                      {(r.status === "PAID" || r.status === "REFUNDED") && (
                        <button type="button" className="bg-btn ghost sm" disabled={busy !== null} onClick={() => void act(r, { action: "open" })} aria-label={`${r.name}: ${t("reopen")}`}>
                          {t("reopen")}
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={6} className="center" style={{ padding: "32px 14px", color: "var(--bg-muted)" }}>
                  {t("none")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>{t("correctionNote")}</p>
    </div>
  );
}
