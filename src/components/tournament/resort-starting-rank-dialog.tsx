"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isResortBlockedAfterRoundOne } from "@/lib/resort-policy";

interface ResortStartingRankDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  publicSlug: string;
  tournamentType?: string;
  onConfirm: (
    confirmSlug: string,
  ) => Promise<{ ok: true } | { ok: false; error?: string }>;
}

export function ResortStartingRankDialog({
  open,
  onOpenChange,
  publicSlug,
  tournamentType,
  onConfirm,
}: ResortStartingRankDialogProps) {
  const t = useTranslations("player");
  const tc = useTranslations("common");
  const [typed, setTyped] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isScheduleBound =
    tournamentType !== undefined && isResortBlockedAfterRoundOne(tournamentType);
  const matches = typed === publicSlug;

  function handleOpenChange(next: boolean) {
    onOpenChange(next);
    if (!next) {
      setTyped("");
      setSubmitting(false);
    }
  }

  async function handleConfirm() {
    if (!matches || isScheduleBound) return;
    setSubmitting(true);
    const result = await onConfirm(publicSlug);
    setSubmitting(false);
    if (result.ok) {
      handleOpenChange(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("resortDangerTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t("resortDangerBody")}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-3 text-sm">
          <p
            role="alert"
            className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300"
          >
            {tc("sortByCurrentRatingNotFideCompliant")}
          </p>
          {isScheduleBound ? (
            <p className="rounded-md bg-destructive/10 p-3 text-destructive">
              {t("resortDangerBlockedScheduleBound")}
            </p>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="resort-slug-confirm">
                {t("resortDangerTypeSlug")}
              </Label>
              <code className="block rounded-sm bg-muted px-2 py-1 font-mono text-sm">
                {publicSlug}
              </code>
              <Input
                id="resort-slug-confirm"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={publicSlug}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
              />
              {typed.length > 0 && !matches && (
                <p className="text-xs text-destructive">
                  {t("resortDangerSlugMismatch")}
                </p>
              )}
            </div>
          )}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={isScheduleBound || !matches || submitting}
            onClick={handleConfirm}
          >
            {t("resortDangerConfirmButton")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
