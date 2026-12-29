import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { CloudUpload } from "lucide-react";
import { isOfflineProfile } from "@/lib/offline/profile";
import { syncStatusTone } from "./sync-logic";

/**
 * The sync state of a tournament taken offline, above every dashboard page
 * of it (docs/plans/offline-single-binary.md, Phase 3b, B), rendered by the
 * tournament layout. Offline profile only: outside it this returns null
 * synchronously (the hosted layout renders exactly as before, no query).
 * Nothing for a tournament that never touched openpairing.org. The state is
 * a word with a coloured dot (never colour alone) and links to the Offline &
 * Sync page.
 */
export function LocalSyncChip({ tournamentId }: { tournamentId: string }) {
  if (!isOfflineProfile()) return null;
  return <LocalSyncChipBody tournamentId={tournamentId} />;
}

async function LocalSyncChipBody({ tournamentId }: { tournamentId: string }) {
  const { db } = await import("@/lib/db");
  const { localSyncStatus, parseLocalState } = await import("@/lib/offline/sync");
  const row = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { eventId: true, remoteId: true, remoteRevision: true, syncState: true },
  });
  if (!row?.remoteId) return null;
  const state = parseLocalState(row.syncState);
  // The cheap status (no payload hash on every page view): "dirty" shows on the Offline & Sync page.
  const status = localSyncStatus({ remoteId: row.remoteId, remoteRevision: row.remoteRevision, state }, null);
  const t = await getTranslations("offlineBinary");
  const format = await getFormatter();
  const tone = syncStatusTone(status);
  return (
    <div role="status" data-testid="local-sync-chip" data-status={status} className="print:hidden flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-sm">
      <CloudUpload aria-hidden="true" className="size-4 shrink-0" />
      <span className="inline-flex items-center gap-1.5 font-medium">
        <span aria-hidden="true" className={`inline-block size-2 rounded-full ${tone.dot}`} />
        {t(`status.${status}`)}
      </span>
      {state.eventId ? <span className="text-muted-foreground">{t("chip.viaEvent")}</span> : null}
      <span className="text-muted-foreground">
        {state.lastPushAt
          ? t("chip.lastPush", { at: format.dateTime(new Date(state.lastPushAt), { dateStyle: "medium", timeStyle: "short" }) })
          : t("chip.noPushYet")}
      </span>
      {state.lastError ? <span className="text-destructive">{t("chip.lastError")}</span> : null}
      <Link href="/sync" className="ms-auto underline underline-offset-2">
        {t("chip.manage")}
      </Link>
    </div>
  );
}
