"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { GameResult } from "@/generated/prisma/client";
import { apiFetch } from "@/lib/client/api-fetch";

interface Props {
  slugOrId: string;
  pairingId?: string;
  boardPairingId?: string;
  raisedByPlayerId: string;
  currentResult: GameResult;
  onDisputed: () => void;
}

const RESULTS: GameResult[] = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
];

export function PortalResultDispute({
  slugOrId,
  pairingId,
  boardPairingId,
  raisedByPlayerId,
  currentResult,
  onDisputed,
}: Props) {
  const t = useTranslations("portal.dispute");
  const [open, setOpen] = useState(false);
  const [claimed, setClaimed] = useState<GameResult>(currentResult);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/public/tournaments/${slugOrId}/disputes`, {
        method: "POST",
        body: { pairingId, boardPairingId, raisedByPlayerId, claimedResult: claimed, reason },
        parse: "none",
        errorBody: "skip",
      });
      if (res.ok) {
        setOpen(false);
        onDisputed();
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
      >
        {t("dispute")}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
          </DialogHeader>
          <p style={{ fontSize: "0.8125rem", color: "var(--bg-ink2)", lineHeight: 1.55 }}>
            {t("body")}
          </p>
          <div className="bg-field">
            <label className="bg-label" htmlFor="dispute-claimed-result">
              {t("claimedResult")}
            </label>
            <select
              id="dispute-claimed-result"
              className="bg-select"
              value={claimed}
              onChange={(e) => setClaimed(e.target.value as GameResult)}
            >
              {RESULTS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="bg-field">
            <label className="bg-label" htmlFor="dispute-reason">
              {t("reasonPlaceholder")}
            </label>
            <textarea
              id="dispute-reason"
              className="bg-textarea"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("reasonPlaceholder")}
              rows={4}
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
              className="bg-btn acc sm"
              onClick={submit}
              disabled={submitting || !reason.trim()}
            >
              {t("submit")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
