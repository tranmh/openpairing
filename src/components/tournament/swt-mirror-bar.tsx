"use client";

import { useLocale, useTranslations } from "next-intl";
import { SwtOverwriteDialog } from "./swt-overwrite-dialog";
import { lastUpdatedLabel } from "./swt-overwrite-logic";

/**
 * The bar above the pairing views of a tournament that mirrors a SwissChess
 * file: when it was last updated, and the update button. The time is
 * formatted in the browser (its time zone), hence no hydration warning on it.
 */
export function SwtMirrorBar({ tournamentId, lastSyncedAt }: { tournamentId: string; lastSyncedAt: string | null }) {
  const t = useTranslations("swtOverwrite");
  const locale = useLocale();
  const time = lastUpdatedLabel(lastSyncedAt, locale);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
      <span>{t("mirrorNotice")}</span>
      {time && (
        <span className="text-muted-foreground" suppressHydrationWarning>
          {t("lastUpdated", { time })}
        </span>
      )}
      <SwtOverwriteDialog tournamentId={tournamentId} lastSyncedAt={lastSyncedAt} />
    </div>
  );
}
