"use client";

import { useTranslations } from "next-intl";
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

/**
 * Break-glass confirmation for actions blocked by the FIDE-mode hard lock
 * (docs/plans/fide-endorsement.md, Workstream A).
 *
 * Shown when a mutation came back 409 with `code: "FIDE_MODE_LOCKED"`.
 * Confirming re-sends the exact same request with `breakGlass: true`, which
 * irreversibly revokes FIDE mode server-side and then performs the action.
 */
export function FideModeBreakGlassDialog({
  open,
  onOpenChange,
  onConfirm,
  actionDescription,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  /** Optional action-specific lead-in (e.g. fideMode.blockedRoundDeletion)
   *  shown above the generic irreversibility warning. */
  actionDescription?: string;
}) {
  const t = useTranslations("fideMode");

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("breakGlassTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {actionDescription ? (
              <>
                {actionDescription}
                <br />
                <br />
              </>
            ) : null}
            {t("breakGlassDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("breakGlassCancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            {t("breakGlassConfirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Shape check for a fetch Response body that signals the FIDE-mode lock. */
export function isFideModeLocked(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    (body as { code?: unknown }).code === "FIDE_MODE_LOCKED"
  );
}
