"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/client/api-fetch";

interface Props {
  slugOrId: string;
  playerId: string;
  rulesText?: string | null;
  rulesUrl?: string | null;
  rulesVersion: string;
  onAccepted: () => void;
}

export function PortalRulesReaccept({ slugOrId, playerId, rulesText, rulesUrl, rulesVersion, onAccepted }: Props) {
  const t = useTranslations("portal.rulesReaccept");
  const [submitting, setSubmitting] = useState(false);

  const accept = async () => {
    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/public/tournaments/${slugOrId}/accept-rules`, {
        method: "POST",
        body: { playerId, rulesVersion },
        parse: "none",
        errorBody: "skip",
      });
      if (res.ok) onAccepted();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={() => undefined}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>
        <p style={{ fontSize: "0.8125rem", lineHeight: 1.55 }}>
          {t("body", { version: rulesVersion })}
        </p>
        {rulesText && (
          <div
            style={{
              maxHeight: 256,
              overflowY: "auto",
              border: "1px solid var(--bg-rule)",
              background: "var(--bg-bg2)",
              padding: 12,
              fontSize: "0.8125rem",
              whiteSpace: "pre-wrap",
            }}
          >
            {rulesText}
          </div>
        )}
        {rulesUrl && (
          <p style={{ fontSize: "0.8125rem" }}>
            <a
              href={rulesUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "var(--bg-accent)", textDecoration: "underline" }}
            >
              {t("viewFull")}
            </a>
          </p>
        )}
        <DialogFooter>
          <button
            type="button"
            className="bg-btn acc"
            onClick={accept}
            disabled={submitting}
          >
            {t("accept")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
