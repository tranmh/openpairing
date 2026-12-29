"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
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
// Type-only: the checker itself imports the TRF writer, which must stay out
// of the client bundle.
import type {
  TrfMissingDataReport,
  TrfMissingField,
} from "@/lib/export/trf-missing-data";
import { apiFetch } from "@/lib/client/api-fetch";

// `name` (a name without Latin letters, written blank) reuses `common.name`.
const FIELD_LABEL_KEYS: Record<TrfMissingField, string> = {
  name: "name",
  birthDate: "trfMissingFieldBirthDate",
  fideId: "trfMissingFieldFideId",
  federation: "trfMissingFieldFederation",
};
const FIELD_ORDER = Object.keys(FIELD_LABEL_KEYS) as TrfMissingField[];

/**
 * "Export TRF" with a pre-download check: FIDE does not rate players without
 * birth date, FIDE ID or federation code, so the button first asks the export
 * route (`?check=1`, same player list as the file) and, when anyone lacks one,
 * shows who and what before letting the arbiter export anyway. A complete
 * field — or a failed check — downloads straight away, exactly as before.
 */
export function TrfExportButton({
  href,
  label,
  title,
  editPlayersHref,
}: {
  /** The download URL, e.g. `/api/tournaments/<id>/export/trf?stageId=…`. */
  href: string;
  label: string;
  title: string;
  /** Where "Edit players" leads; hidden for read-only viewers. */
  editPlayersHref?: string;
}) {
  const t = useTranslations("tournament");
  const tc = useTranslations("common");
  const [checking, setChecking] = useState(false);
  const [report, setReport] = useState<TrfMissingDataReport | null>(null);

  function download() {
    window.location.assign(href);
  }

  async function handleClick() {
    setChecking(true);
    try {
      const checkUrl = `${href}${href.includes("?") ? "&" : "?"}check=1`;
      const res = await apiFetch<TrfMissingDataReport>(checkUrl, {
        headers: { Accept: "application/json" },
        errorBody: "skip",
      });
      if (!res.ok) {
        // Gate errors (wrong type, stage required, …) come back as the same
        // plain-text 400 the download shows — let the download surface them.
        download();
        return;
      }
      const result = res.data;
      if (result.players.length === 0) {
        download();
      } else {
        setReport(result);
      }
    } catch {
      download();
    } finally {
      setChecking(false);
    }
  }

  const fieldLabel = (field: TrfMissingField) =>
    field === "name" ? tc(FIELD_LABEL_KEYS[field]) : t(FIELD_LABEL_KEYS[field]);

  return (
    <>
      <Button
        variant="outline"
        title={title}
        onClick={handleClick}
        disabled={checking}
        aria-busy={checking}
        data-testid="trf-export-button"
      >
        {label}
      </Button>
      <AlertDialog
        open={report !== null}
        onOpenChange={(open) => {
          if (!open) setReport(null);
        }}
      >
        <AlertDialogContent className="data-[size=default]:sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("trfMissingDataTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("trfMissingDataBody", {
                missing: report?.players.length ?? 0,
                total: report?.playerCount ?? 0,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {report && (
            <div className="min-w-0 space-y-3 text-sm">
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {FIELD_ORDER.filter((field) => report.counts[field] > 0).map(
                  (field) => (
                    <li key={field}>
                      {t("trfMissingFieldCount", {
                        field: fieldLabel(field),
                        count: report.counts[field],
                      })}
                    </li>
                  ),
                )}
              </ul>
              <div
                className="max-h-60 overflow-y-auto rounded-md border"
                role="region"
                aria-label={t("trfMissingPlayersLabel")}
                tabIndex={0}
              >
                <table className="w-full text-left">
                  <thead className="sticky top-0 bg-background">
                    <tr className="border-b">
                      <th scope="col" className="px-2 py-1 font-medium">
                        {t("trfMissingColumnRank")}
                      </th>
                      <th scope="col" className="px-2 py-1 font-medium">
                        {t("trfMissingColumnPlayer")}
                      </th>
                      <th scope="col" className="px-2 py-1 font-medium">
                        {t("trfMissingColumnMissing")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.players.map((player) => (
                      <tr key={player.id} className="border-b last:border-0">
                        <td className="px-2 py-1 tabular-nums">{player.startingRank}</td>
                        <td className="px-2 py-1">{player.name}</td>
                        <td className="px-2 py-1">
                          {player.missing.map(fieldLabel).join(", ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            {editPlayersHref && (
              <Link href={editPlayersHref} className={buttonVariants({ variant: "outline" })}>
                {t("trfMissingEditPlayers")}
              </Link>
            )}
            <AlertDialogAction onClick={download}>{t("trfMissingExportAnyway")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
