"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { SerializedApiToken } from "@/lib/validations/api-token";
import {
  formatTokenDate,
  scopeLabelKey,
  statusLabelKey,
  statusTagVariant,
} from "./api-token-display";

interface ApiTokensTableProps {
  tokens: SerializedApiToken[];
  /** Copy for the empty state (differs between "your tokens" and the admin view). */
  emptyText: string;
  /** Called after the user confirmed revocation. */
  onRevoke: (token: SerializedApiToken) => void | Promise<void>;
  /** Token id whose revoke request is in flight (disables its button). */
  revokingId?: string | null;
}

/**
 * Token list shared by /account/tokens and the admin "API tokens" dialog.
 * Revocation always goes through a confirm dialog; the caller performs the
 * request and the toast.
 */
export function ApiTokensTable({ tokens, emptyText, onRevoke, revokingId }: ApiTokensTableProps) {
  const t = useTranslations("apiTokens");
  const locale = useLocale();
  const [pending, setPending] = useState<SerializedApiToken | null>(null);

  if (tokens.length === 0) {
    return (
      <p className="bg-empty" data-testid="api-tokens-empty" style={{ padding: "24px 16px", margin: 0 }}>
        {emptyText}
      </p>
    );
  }

  return (
    <>
      {/* position:relative makes the scroll wrapper the containing block of the
          absolutely-positioned sr-only header label; otherwise that span escapes
          the overflow clip and widens the page on mobile. */}
      <div style={{ position: "relative", border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
        <table className="bg-table" data-testid="api-tokens-table">
          <thead>
            <tr>
              <th scope="col">{t("colName")}</th>
              <th scope="col">{t("colPrefix")}</th>
              <th scope="col">{t("colScope")}</th>
              <th scope="col">{t("colStatus")}</th>
              <th scope="col">{t("colCreated")}</th>
              <th scope="col">{t("colExpires")}</th>
              <th scope="col">{t("colLastUsed")}</th>
              <th scope="col">
                <span className="sr-only">{t("colActions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {tokens.map((tok) => (
              <tr key={tok.id} data-testid="api-token-row" data-token-id={tok.id} data-status={tok.status}>
                <td style={{ fontWeight: 500 }}>
                  <span style={{ wordBreak: "break-word" }}>{tok.name}</span>
                  {tok.allowDestructive ? (
                    <span className="bg-tag err" style={{ marginInlineStart: 8 }}>
                      {t("destructiveBadge")}
                    </span>
                  ) : null}
                </td>
                <td style={{ fontFamily: "var(--bg-mono)", fontSize: "0.75rem", whiteSpace: "nowrap" }} dir="ltr">
                  {tok.prefix}…
                </td>
                <td style={{ whiteSpace: "nowrap" }}>{t(scopeLabelKey(tok.scope))}</td>
                <td>
                  <span className={`bg-tag ${statusTagVariant(tok.status)}`} data-testid="api-token-status">
                    {t(statusLabelKey(tok.status))}
                  </span>
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <TokenDate iso={tok.createdAt} locale={locale} fallback="—" />
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <TokenDate iso={tok.expiresAt} locale={locale} fallback={t("neverExpires")} />
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <TokenDate iso={tok.lastUsedAt} locale={locale} fallback={t("neverUsed")} />
                </td>
                <td style={{ textAlign: "end", whiteSpace: "nowrap" }}>
                  {tok.status !== "revoked" ? (
                    <button
                      type="button"
                      className="bg-btn ghost sm"
                      style={{ color: "var(--bg-err)" }}
                      disabled={revokingId === tok.id}
                      aria-label={`${t("revoke")}: ${tok.name}`}
                      onClick={() => setPending(tok)}
                    >
                      {t("revoke")}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("revokeConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("revokeConfirmBody", { name: pending?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("revokeCancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              data-testid="api-token-revoke-confirm"
              onClick={() => {
                if (pending) void onRevoke(pending);
              }}
            >
              {t("revoke")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function TokenDate({ iso, locale, fallback }: { iso: string | null; locale: string; fallback: string }) {
  const text = formatTokenDate(iso, locale);
  if (!iso || !text) return <span style={{ color: "var(--bg-muted)" }}>{fallback}</span>;
  // Server and browser may sit in different time zones; the date is
  // informational, so tolerate a hydration-time day shift.
  return (
    <time dateTime={iso} title={iso} suppressHydrationWarning>
      {text}
    </time>
  );
}
