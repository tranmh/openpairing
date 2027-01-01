"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sendCompletedReports } from "./notify-completed-api";

interface NotifyCompletedButtonProps {
  tournamentId: string;
  status: string;
  /** visibility === "PUBLISHED": a DRAFT tournament has no public portal or report. */
  published: boolean;
}

/**
 * "Send reports now" (docs/plans/player-journey-bundle.md, C1): the daily
 * cron mails the players of a finished tournament within 7 days; this sends
 * the mail at once. An email already mailed is skipped by the server.
 * Disabled, with the reason, until the tournament is COMPLETED and while it
 * is unpublished. The overview
 * renders it for writers only and never for a test copy.
 */
export function NotifyCompletedButton({ tournamentId, status, published }: NotifyCompletedButtonProps) {
  const [loading, setLoading] = useState(false);
  const t = useTranslations("tournament.notifyCompleted");
  const completed = status === "COMPLETED";
  // The first reason that holds is shown; null = the button can send.
  const reason = !completed ? t("disabledReason") : !published ? t("notPublishedReason") : null;
  const reasonId = `notify-completed-reason-${tournamentId}`;

  async function handleClick() {
    setLoading(true);
    try {
      const res = await sendCompletedReports(tournamentId);
      if (!res.ok) {
        toast.error(res.error || t("error"));
      } else if (res.data.failed > 0) {
        toast.error(t("someFailed", { sent: res.data.sent, failed: res.data.failed }));
      } else if (res.data.sent === 0) {
        toast.info(t("nothingNew"));
      } else {
        toast.success(t("sent", { sent: res.data.sent, skipped: res.data.skipped }));
      }
    } catch {
      toast.error(t("error"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <Button
        variant="outline"
        size="sm"
        disabled={reason !== null || loading}
        onClick={handleClick}
        aria-describedby={reason === null ? undefined : reasonId}
      >
        <Mail className="mr-2 h-4 w-4" aria-hidden="true" />
        {t("button")}
      </Button>
      {reason !== null && (
        <p id={reasonId} style={{ fontSize: "0.6875rem", color: "var(--bg-muted)", margin: 0 }}>
          {reason}
        </p>
      )}
    </div>
  );
}
