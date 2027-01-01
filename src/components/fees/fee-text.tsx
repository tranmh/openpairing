"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { quoteFee, reasonText, type FeePlayer, type FeeReason, type FeeSettings } from "@/lib/fees/tiers";

export function useMoney(currency: string) {
  const format = useFormat();
  return (amount: number) => `${format.number(amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

export function FeeReasonText({ reason }: { reason: FeeReason }) {
  const t = useTranslations("fees.reason");
  const format = useFormat();
  return <>{reasonText(reason, t, format.day)}</>;
}

/** Every price of a tournament. */
export function FeeList({ fees, currency }: { fees: FeeSettings; currency: string }) {
  const t = useTranslations("fees");
  const money = useMoney(currency);
  if (fees.amount === null) return null;
  const prices: { amount: number; reason: FeeReason }[] = [{ amount: fees.amount, reason: { kind: "NORMAL" } }, ...fees.tiers.map((tier) => ({ amount: tier.price, reason: tier }))];
  return (
    <div data-testid="fee-list" style={{ fontSize: "0.8125rem" }}>
      <strong>{t("title")}:</strong>
      <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }}>
        {prices.map((p, i) => (
          <li key={i}>
            {money(p.amount)}: <FeeReasonText reason={p.reason} />
          </li>
        ))}
      </ul>
      {fees.tiers.length > 0 && <small style={{ color: "var(--bg-muted)" }}>{t("cheapestNote")}</small>}
    </div>
  );
}

/** What these players will pay and why, before the form is sent: the rule the server applies. */
export function FeePreview({ fees, currency, players }: { fees: FeeSettings; currency: string; players: readonly (FeePlayer & { name?: string })[] }) {
  const t = useTranslations("fees");
  const money = useMoney(currency);
  const now = new Date();
  const quotes = players.map((p) => ({ name: p.name, quote: quoteFee(fees, p, now) }));
  if (quotes.some((q) => q.quote === null)) return null;
  return (
    <div className="bg-panel" data-testid="fee-preview" aria-live="polite" style={{ padding: "10px 14px", fontSize: "0.8125rem" }}>
      {quotes.map((q, i) => (
        <p key={i} style={{ margin: "2px 0" }}>
          {players.length > 1 && q.name ? `${q.name}: ` : `${t("yourPrice")}: `}
          <strong>{money(q.quote!.amount)}</strong> (<FeeReasonText reason={q.quote!.reason} />)
        </p>
      ))}
      <small style={{ color: "var(--bg-muted)" }}>{t("fixedNote")}</small>
    </div>
  );
}
