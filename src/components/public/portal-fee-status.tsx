"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { Receipt } from "lucide-react";
import type { ReceiptLink } from "@/lib/fees/load";
import type { FeeStatus } from "@/generated/prisma/client";

interface Props {
  status: FeeStatus;
  amount?: number | null;
  currency?: string;
  receipts?: readonly (ReceiptLink & { href: string })[];
}

export function PortalFeeStatus({ status, amount, currency = "EUR", receipts = [] }: Props) {
  const t = useTranslations("portal.feeStatus");
  const format = useFormat();
  const tagClass: Record<FeeStatus, string> = {
    PAID: "bg-tag ok",
    UNPAID: "bg-tag warn",
    WAIVED: "bg-tag muted",
    REFUNDED: "bg-tag muted",
  };

  return (
    <div className="bg-form-card">
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Receipt
          className="h-5 w-5"
          aria-hidden="true"
          style={{ color: "var(--bg-muted)" }}
        />
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontSize: "0.8125rem", fontWeight: 500 }}>{t("title")}</div>
            {amount != null && (
              <div
                className="mono"
                style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginTop: 2 }}
              >
                {format.number(amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}
              </div>
            )}
          </div>
          <span className={tagClass[status]}>
            {t(status.toLowerCase() as "paid" | "unpaid" | "waived" | "refunded")}
          </span>
        </div>
      </div>
      {receipts.map((r) => (
        <p key={r.id} style={{ margin: "10px 0 0", fontSize: "0.8125rem" }}>
          <a href={r.href} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
            {t(r.cancels ? "cancellation" : "receipt")} {r.number}
          </a>
        </p>
      ))}
      {status === "UNPAID" && (
        <p
          style={{
            marginTop: 10,
            fontSize: "0.6875rem",
            color: "var(--bg-muted)",
          }}
        >
          {t("payAtDesk")}
        </p>
      )}
    </div>
  );
}
