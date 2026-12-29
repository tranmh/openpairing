"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { releaseCheckout } from "./checkout-api";

/**
 * "Release" of the checkout banner (break-glass): a confirm dialog that says
 * what is lost — the laptop's changes since its last push can no longer be
 * uploaded into this tournament — and asks why (audit-logged).
 */
export function CheckoutReleaseButton({ tournamentId }: { tournamentId: string }) {
  const t = useTranslations("offlineSync");
  const router = useRouter();
  const reasonId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const release = async () => {
    setSaving(true);
    try {
      const res = await releaseCheckout(tournamentId, reason.trim());
      if (!res.ok) {
        toast.error(res.error || t("release.failed"));
        return;
      }
      toast.success(t("release.done"));
      setOpen(false);
      router.refresh();
    } catch {
      toast.error(t("release.failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="checkout-release"
        onClick={() => setOpen(true)}
        style={{ color: "inherit", borderColor: "currentColor", background: "transparent" }}
      >
        {t("release.button")}
      </Button>
      <AlertDialog open={open} onOpenChange={(o) => !saving && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("release.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("release.body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <label htmlFor={reasonId} className="text-sm font-medium">
            {t("release.reasonLabel")}
          </label>
          <Textarea
            id={reasonId}
            data-testid="checkout-release-reason"
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>{t("release.cancel")}</AlertDialogCancel>
            {/* A plain button, not AlertDialogAction (a Close primitive): a
                refusal keeps the dialog and the reason typed. */}
            <Button
              type="button"
              data-testid="checkout-release-confirm"
              disabled={saving || reason.trim().length === 0}
              onClick={() => void release()}
            >
              {t("release.confirm")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
