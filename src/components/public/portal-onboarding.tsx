"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Props {
  tournamentId: string;
  showWalkthrough: boolean;
  onComplete: () => void;
}

const STORAGE_KEY = (id: string) => `portal_seen_${id}`;

export function PortalOnboarding({ tournamentId, showWalkthrough, onComplete }: Props) {
  const t = useTranslations("portal.onboarding");
  // Initial state read happens synchronously during render (in client) — avoids
  // the "setState in useEffect" lint and the brief flash of empty modal.
  const initialOpen = (() => {
    if (!showWalkthrough) return false;
    if (typeof window === "undefined") return false;
    return !window.localStorage.getItem(STORAGE_KEY(tournamentId));
  })();
  const [open, setOpen] = useState(initialOpen);
  const [step, setStep] = useState(0);

  const dismiss = () => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY(tournamentId), "1");
    }
    setOpen(false);
    onComplete();
  };

  const steps: Array<{ title: string; body: string }> = [
    { title: t("step1Title"), body: t("step1Body") },
    { title: t("step2Title"), body: t("step2Body") },
    { title: t("step3Title"), body: t("step3Body") },
  ];

  const current = steps[step];

  return (
    <Dialog open={open} onOpenChange={(v) => !v && dismiss()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{current.title}</DialogTitle>
        </DialogHeader>
        <p style={{ fontSize: "0.8125rem", color: "var(--bg-ink2)", lineHeight: 1.55 }}>
          {current.body}
        </p>
        <DialogFooter>
          <button type="button" className="bg-btn ghost sm" onClick={dismiss}>
            {t("skip")}
          </button>
          {step < steps.length - 1 ? (
            <button
              type="button"
              className="bg-btn acc sm"
              onClick={() => setStep(step + 1)}
            >
              {t("next")}
            </button>
          ) : (
            <button type="button" className="bg-btn acc sm" onClick={dismiss}>
              {t("done")}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
