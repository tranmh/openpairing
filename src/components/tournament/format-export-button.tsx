"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { checkFormatExport, formatExportUrl, type FormatExportCheck } from "./format-export-api";

/**
 * The TRF files of a tournament played in several formats, one per format
 * (docs/plans/match-formats.md): what each holds, whose data is missing, and
 * the games played after a match was won, which FIDE rates only with a waiver.
 */
export function FormatExportButton({ tournamentId, editPlayersHref }: { tournamentId: string; editPlayersHref?: string }) {
  const t = useTranslations("matchFormat");
  const tt = useTranslations("tournament");
  const tc = useTranslations("common");
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<FormatExportCheck | null>(null);
  const [waiver, setWaiver] = useState(false);

  async function load(afterDecision: boolean) {
    setChecking(true);
    try {
      const res = await checkFormatExport(tournamentId, afterDecision);
      if (!res.ok) {
        toast.error(res.error || tt("dwzCheckFailed"));
        return;
      }
      setWaiver(afterDecision);
      setCheck(res.data);
    } catch {
      toast.error(tt("dwzCheckFailed"));
    } finally {
      setChecking(false);
    }
  }

  const field = { name: tc("name"), birthDate: tt("trfMissingFieldBirthDate"), fideId: tt("trfMissingFieldFideId"), federation: tt("trfMissingFieldFederation") };
  const hasGaps = check?.files.some((f) => f.missing.players.length > 0) ?? false;
  return (
    <>
      <Button variant="outline" onClick={() => void load(waiver)} disabled={checking} aria-busy={checking} data-testid="format-export-button">
        {t("files")}
      </Button>
      <Dialog open={check !== null} onOpenChange={(open) => !open && setCheck(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-testid="format-export">
          <DialogHeader>
            <DialogTitle>{t("files")}</DialogTitle>
            <DialogDescription>{t("filesIntro")}</DialogDescription>
          </DialogHeader>
          {check?.files.length === 0 && <p className="text-sm">{t("noFiles")}</p>}
          <ul className="min-w-0 space-y-4 text-sm">
            {check?.files.map((file) => (
              <li key={file.format} className="space-y-1" data-testid={`format-file-${file.format}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>{t(file.format)}</strong> · {t("games")}: {file.games}
                  </span>
                  <a href={formatExportUrl(tournamentId, file.format, waiver)} download className={buttonVariants({ variant: "outline", size: "sm" })} title={file.fileName}>
                    {t("download")}
                  </a>
                </div>
                {file.missing.players.length > 0 && (
                  <div>
                    {tt("trfMissingPlayersLabel")}:
                    <ul className="list-disc pl-5 break-words">
                      {file.missing.players.map((p) => (
                        <li key={p.id}>
                          {p.name}: {p.missing.map((m) => field[m]).join(", ")}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {file.unrated.length > 0 && <p className="break-words">{t("unrated", { names: file.unrated.join("; ") })}</p>}
              </li>
            ))}
          </ul>
          {(check?.afterDecision ?? 0) > 0 && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={waiver} disabled={checking} onChange={(e) => void load(e.target.checked)} />
              <span>
                {t("waiver")}
                <small className="block text-muted-foreground">{t("waiverHelp", { count: check!.afterDecision })}</small>
              </span>
            </label>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {hasGaps && editPlayersHref && (
              <Link href={editPlayersHref} className={buttonVariants({ variant: "outline" })}>
                {tt("trfMissingEditPlayers")}
              </Link>
            )}
            {(check?.files.length ?? 0) > 0 && (
              <a href={formatExportUrl(tournamentId, "ALL", waiver)} download className={buttonVariants({ variant: "default" })} data-testid="format-export-zip">
                {t("zip")}
              </a>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
