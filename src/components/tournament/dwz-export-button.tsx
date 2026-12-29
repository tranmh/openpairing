"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { DwzExportCheck } from "@/lib/export/dwz-export";
import { checkDwzExport, dwzExportUrl } from "./dwz-export-api";

/**
 * "Export DWZ" with a pre-download check (altbach-day FINDING-36): the DSB
 * format needs every player's birth year, the time control, the location, …;
 * the button first asks the export route (`?check=1`) and, when the file
 * cannot be built, lists what is missing (players named) in a dialog on the
 * dashboard, with the way to the players and the settings. Nothing to export
 * anyway: the DSB refuses such a file. A complete tournament downloads
 * straight away — unless it carries team results the director has not
 * approved yet (final review): then a notice names them and asks first.
 */
export function DwzExportButton({
  tournamentId,
  title,
  editPlayersHref,
  editSetupHref,
}: {
  tournamentId: string;
  title: string;
  /** Where "Edit players" / "Edit setup" lead; hidden for read-only viewers. */
  editPlayersHref?: string;
  editSetupHref?: string;
}) {
  const t = useTranslations("tournament");
  const tc = useTranslations("common");
  const [checking, setChecking] = useState(false);
  const [refusal, setRefusal] = useState<DwzExportCheck | null>(null);
  // Final review: the file can be built but carries results not approved yet.
  const [notice, setNotice] = useState<DwzExportCheck | null>(null);

  async function handleClick() {
    setChecking(true);
    try {
      const res = await checkDwzExport(tournamentId);
      if (!res.ok) {
        toast.error(res.error || t("dwzCheckFailed"));
        return;
      }
      if (res.data.ok && (res.data.notices?.length ?? 0) > 0) {
        setNotice(res.data);
      } else if (res.data.ok) {
        window.location.assign(dwzExportUrl(tournamentId));
      } else {
        setRefusal(res.data);
      }
    } catch {
      toast.error(t("dwzCheckFailed"));
    } finally {
      setChecking(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        title={title}
        onClick={handleClick}
        disabled={checking}
        aria-busy={checking}
        data-testid="dwz-export-button"
      >
        {t("exportDwz")}
      </Button>
      <AlertDialog
        open={refusal !== null}
        onOpenChange={(open) => {
          if (!open) setRefusal(null);
        }}
      >
        <AlertDialogContent className="data-[size=default]:sm:max-w-lg" data-testid="dwz-export-refused">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("dwzCheckTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{refusal?.title}</AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="min-w-0 list-disc space-y-1 break-words pl-5 text-sm">
            {(refusal?.issues ?? []).map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("close")}</AlertDialogCancel>
            {editSetupHref && (
              <Link href={editSetupHref} className={buttonVariants({ variant: "outline" })}>
                {t("editSetup")}
              </Link>
            )}
            {editPlayersHref && (
              <Link href={editPlayersHref} className={buttonVariants({ variant: "default" })}>
                {t("trfMissingEditPlayers")}
              </Link>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={notice !== null}
        onOpenChange={(open) => {
          if (!open) setNotice(null);
        }}
      >
        <AlertDialogContent className="data-[size=default]:sm:max-w-lg" data-testid="dwz-export-notice">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("dwzNoticeTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{notice?.title}</AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="min-w-0 list-disc space-y-1 break-words pl-5 text-sm">
            {(notice?.notices ?? []).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <Button
              data-testid="dwz-export-anyway"
              onClick={() => {
                setNotice(null);
                window.location.assign(dwzExportUrl(tournamentId));
              }}
            >
              {t("dwzDownloadAnyway")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
