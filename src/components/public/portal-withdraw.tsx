"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LogOut } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

interface Props {
  slugOrId: string;
  playerId: string;
  withdrawnAt: string | null;
  onWithdrawn: () => void;
}

export function PortalWithdraw({ slugOrId, playerId, withdrawnAt, onWithdrawn }: Props) {
  const t = useTranslations("portal.withdraw");
  const format = useFormat();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (withdrawnAt) {
    return (
      <div className="bg-form-card">
        <p
          style={{
            fontSize: 13,
            color: "var(--bg-muted)",
            margin: 0,
          }}
        >
          {t("alreadyWithdrawn", { date: format.date(withdrawnAt) })}
        </p>
      </div>
    );
  }

  const submit = async () => {
    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/public/tournaments/${slugOrId}/withdraw`, {
        method: "POST",
        body: { playerId, reason },
        parse: "none",
        errorBody: "skip",
      });
      if (res.ok) {
        setOpen(false);
        onWithdrawn();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="bg-btn ghost sm"
        onClick={() => setOpen(true)}
        style={{ color: "var(--bg-err)", borderColor: "var(--bg-err)" }}
      >
        <LogOut className="h-4 w-4" aria-hidden="true" />
        {t("withdraw")}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
          </DialogHeader>
          <p style={{ fontSize: 13, color: "var(--bg-ink2)", lineHeight: 1.55 }}>
            {t("warning")}
          </p>
          <div className="bg-field">
            <label className="bg-label" htmlFor="withdraw-reason">
              {t("reasonPlaceholder")}
            </label>
            <textarea
              id="withdraw-reason"
              className="bg-textarea"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("reasonPlaceholder")}
              rows={3}
            />
          </div>
          <DialogFooter>
            <button
              type="button"
              className="bg-btn ghost sm"
              onClick={() => setOpen(false)}
            >
              {t("cancel")}
            </button>
            <button
              type="button"
              className="bg-btn danger sm"
              onClick={submit}
              disabled={submitting}
            >
              {t("confirm")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
