"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/league/confirm-dialog";
import { apiFetch } from "@/lib/client/api-fetch";
import type { OwnRegistration } from "@/lib/registration/manage";
import type { RegistrationField } from "@/lib/registration/requirements";
import { FeeReasonText, useMoney } from "@/components/fees/fee-text";
import { RegistrationForm } from "./registration-form";

const TAG = { PENDING: "warn", APPROVED: "ok", REJECTED: "err", WITHDRAWN: "muted", WAITLISTED: "warn" } as const;
const LABEL = { PENDING: "pending", APPROVED: "approved", REJECTED: "rejected", WITHDRAWN: "withdrawn", WAITLISTED: "waitlisted" } as const;

/** The entries a visitor made, each to change or withdraw while that is possible. `token`: from a personal link. */
export function OwnRegistrations({
  slugOrId,
  registrations,
  canChange,
  beforeStart,
  currency,
  required,
  schoolTournament,
  token,
  onChanged,
}: {
  slugOrId: string;
  registrations: readonly OwnRegistration[];
  canChange: boolean;
  /** Whoever waits, or came from the waiting list, may step back until the start. */
  beforeStart: boolean;
  currency: string;
  required: readonly RegistrationField[];
  schoolTournament: boolean;
  token?: string;
  onChanged: () => void;
}) {
  const t = useTranslations("registration");
  const tc = useTranslations("common");
  const tf = useTranslations("fees");
  const money = useMoney(currency);
  const [editing, setEditing] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState<OwnRegistration | null>(null);
  const [busy, setBusy] = useState(false);

  async function withdraw(r: OwnRegistration) {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/public/tournaments/${slugOrId}/registrations/${r.id}`, { method: "PATCH", body: { action: "withdraw", token }, errorBody: "lenient" });
      if (!res.ok) {
        toast.error(res.error || tc("actionFailed"));
        return;
      }
      toast.success(t("withdrawDone", { name: r.player.name }));
      setWithdrawing(null);
      onChanged();
    } catch {
      toast.error(tc("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  const edited = registrations.find((r) => r.id === editing);
  return (
    <div className="bg-form-card" data-testid="own-registrations">
      <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{t(token ? "manageTitle" : "yourRegistrations")}</h3>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {registrations.map((r) => {
          const current = r.status === "PENDING" || r.status === "APPROVED" || r.status === "WAITLISTED";
          const changeable = canChange && current;
          const withdrawable = changeable || (beforeStart && current && (r.promoted || r.status === "WAITLISTED"));
          return (
            <li key={r.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "8px 12px", background: "var(--bg-surface)", border: "1px solid var(--bg-rule)" }}>
              <span style={{ fontWeight: 500, flex: "1 1 160px", overflowWrap: "anywhere" }}>{r.player.name}</span>
              <span className={`bg-tag ${TAG[r.status]}`}>{t(LABEL[r.status])}</span>
              {changeable && (
                  <button type="button" className="bg-btn ghost sm" onClick={() => setEditing(editing === r.id ? null : r.id)} aria-expanded={editing === r.id} aria-label={t("editTitle", { name: r.player.name })}>
                    {t("edit")}
                  </button>
              )}
              {withdrawable && (
                  <button type="button" className="bg-btn ghost sm" onClick={() => setWithdrawing(r)} aria-label={`${t("withdraw")}: ${r.player.name}`}>
                    {t("withdraw")}
                  </button>
              )}
              {r.place && <strong data-testid="waitlist-place" style={{ flexBasis: "100%", fontSize: "0.8125rem" }}>{t("waitlistPlace", { place: r.place })}</strong>}
              {r.fee && current && (
                <span data-testid="own-fee" style={{ flexBasis: "100%", fontSize: "0.75rem", color: "var(--bg-muted)" }}>
                  {tf("title")}: {money(r.fee.amount)} (<FeeReasonText reason={r.fee.reason} />)
                </span>
              )}
              {r.receipts?.map((x) => (
                <a key={x.id} href={`/api/public/tournaments/${slugOrId}/receipts/${x.id}${token ? `?token=${encodeURIComponent(token)}` : ""}`} target="_blank" rel="noreferrer" style={{ flexBasis: "100%", fontSize: "0.75rem", textDecoration: "underline" }}>
                  {tf(x.cancels ? "receipt.cancellation" : "receipt.title")} {x.number}
                </a>
              ))}
              {r.status === "REJECTED" && r.rejectionNote && <span style={{ flexBasis: "100%", fontSize: "0.75rem", color: "var(--bg-err)" }}>{r.rejectionNote}</span>}
            </li>
          );
        })}
      </ul>
      {!canChange && <p style={{ margin: "10px 0 0", fontSize: "0.75rem", color: "var(--bg-muted)" }}>{t("manageOver")}</p>}
      {edited && canChange && (
        <div style={{ marginTop: 14 }}>
          <RegistrationForm
            key={edited.id}
            slugOrId={slugOrId}
            contact={null}
            initial={edited.player}
            editing={{ id: edited.id, token }}
            required={required}
            schoolTournament={schoolTournament}
            onDone={() => {
              setEditing(null);
              onChanged();
            }}
            onCancel={() => setEditing(null)}
          />
        </div>
      )}
      <ConfirmDialog
        open={withdrawing !== null}
        title={t("withdraw")}
        description={withdrawing ? t("withdrawConfirm", { name: withdrawing.player.name }) : ""}
        confirmLabel={t("withdraw")}
        busy={busy}
        testId="withdraw-registration"
        destructive
        onConfirm={() => withdrawing && void withdraw(withdrawing)}
        onCancel={() => setWithdrawing(null)}
      />
    </div>
  );
}
