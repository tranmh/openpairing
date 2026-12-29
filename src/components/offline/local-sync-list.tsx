"use client";

import Link from "next/link";
import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import type { LocalSyncEntry } from "@/lib/offline/binary-sync";
import type { SyncAction } from "@/lib/offline/sync";
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import { CONFIRMED_ACTIONS, orderedActions, serverDownloadUrl, syncStatusTone, visibleEntries } from "./sync-logic";
import { SyncBlockDialog } from "./sync-block-dialog";
import type { SyncActionOutcome } from "./use-offline-sync";

/**
 * "On this computer" (Phase 3b, B): every local event and tournament linked
 * to openpairing.org, or that could be uploaded, with its state (a word and
 * a dot), the last push, pending registrations, the last error, and the
 * actions its state allows. Ending or replacing actions ask first.
 */
export function LocalSyncList({
  entries,
  busy,
  onAction,
  serverUrl = null,
}: {
  entries: LocalSyncEntry[];
  busy: string | null;
  onAction: (action: SyncAction, kind: "tournament" | "event", id: string) => Promise<SyncActionOutcome>;
  /** The connected server (its /download is the way out of an outdated app). */
  serverUrl?: string | null;
}) {
  const t = useTranslations("offlineBinary");
  const format = useFormatter();
  const [confirm, setConfirm] = useState<{ action: SyncAction; entry: LocalSyncEntry } | null>(null);
  const [blocked, setBlocked] = useState<{ block: BlockPayload; action: SyncAction; entry: LocalSyncEntry } | null>(null);
  const shown = visibleEntries(entries);
  const downloadUrl = serverDownloadUrl(serverUrl);

  async function run(action: SyncAction, entry: LocalSyncEntry) {
    const r = await onAction(action, entry.kind, entry.id);
    if (r.ok) {
      toast.success(t(`done.${action}`));
      // The server re-checked the cross-team lineup rules (lock-in, forfeit
      // cap, same day across the season): explained notices, the push applied.
      if (r.lineupNotices) toast.warning(t("lineupNotices", { count: r.lineupNotices }));
    }
    // A refusal with a way out: the explained block (finding 73). Anything else (network): a quiet toast; the row shows the state.
    else if (r.block) setBlocked({ block: r.block, action, entry });
    else toast.error(r.serverMessage && r.serverMessage !== r.error ? `${r.error || t("actionFailed")} (${r.serverMessage})` : r.error || t("actionFailed"));
  }

  const b = blocked;
  const handlers = b
    ? {
        // Upload as a new tournament asks first, as from its own button (a tournament only).
        ...(b.entry.kind === "tournament" ? { uploadAsNew: () => setConfirm({ action: "uploadAsNew", entry: b.entry }) } : {}),
        ...(downloadUrl ? { openDownload: () => void window.open(downloadUrl, "_blank", "noopener,noreferrer") } : {}),
        retrySyncAction: () => void run(b.action, b.entry),
        fetchSyncStatus: () => void run("fetchStatus", b.entry),
      }
    : {};

  return (
    <Card data-testid="sync-local-list">
      <CardHeader>
        <CardTitle>{t("local.title")}</CardTitle>
        <CardDescription>{t("local.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("local.empty")}</p>
        ) : (
          <ul className="divide-y">
            {shown.map((entry) => {
              const tone = syncStatusTone(entry.status);
              const rowBusy = busy === `${entry.kind}:${entry.id}`;
              const members = entry.kind === "event" ? entries.filter((e) => e.kind === "tournament" && e.eventId === entry.id) : [];
              return (
                <li key={`${entry.kind}:${entry.id}`} className="space-y-1 py-3" data-testid="sync-local-row" data-kind={entry.kind} data-status={entry.status} data-id={entry.id}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="min-w-0 flex-1 font-medium" dir="auto" style={{ overflowWrap: "anywhere" }}>
                      {entry.kind === "event" ? (
                        <Link href={`/events/${entry.id}`} className="hover:underline">{t("local.eventName", { name: entry.name })}</Link>
                      ) : (
                        <Link href={`/tournaments/${entry.id}`} className="hover:underline">{entry.name}</Link>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-sm" data-testid="sync-status">
                      <span aria-hidden="true" className={`inline-block size-2 rounded-full ${tone.dot}`} />
                      {t(`status.${entry.status}`)}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {entry.demo
                      ? t("local.demo")
                      : entry.lastPushAt
                        ? t("local.lastPush", { at: format.dateTime(new Date(entry.lastPushAt), { dateStyle: "medium", timeStyle: "short" }) })
                        : entry.status === "local-only"
                          ? t("local.neverUploaded")
                          : t("local.noPushYet")}
                    {entry.pendingRegistrations > 0 ? ` · ${t("local.pendingRegistrations", { count: entry.pendingRegistrations })}` : ""}
                    {members.length > 0 ? ` · ${t("local.tournamentCount", { count: members.length })}` : ""}
                  </p>
                  {entry.released ? <p className="text-sm text-destructive">{t("local.released")}</p> : null}
                  {entry.status === "conflict" ? <p className="text-sm text-destructive">{t("local.conflict")}</p> : null}
                  {entry.lastError ? (
                    <p className="text-xs text-destructive" data-testid="sync-last-error">
                      {t("local.lastError", { code: entry.lastError.code })}
                    </p>
                  ) : null}
                  {entry.actions.length > 0 ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {orderedActions(entry.actions).map((action) => (
                        <Button
                          key={action}
                          size="sm"
                          variant={action === "push" || action === "upload" ? "default" : "outline"}
                          disabled={busy !== null}
                          onClick={() => (CONFIRMED_ACTIONS.has(action) ? setConfirm({ action, entry }) : run(action, entry))}
                          data-action={action}
                        >
                          {rowBusy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                          {t(`action.${action}`)}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
      <SyncBlockDialog block={blocked?.block ?? null} onClose={() => setBlocked(null)} handlers={handlers} />
      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm ? t(`confirm.${confirm.action}.title`) : ""}</AlertDialogTitle>
            <AlertDialogDescription>{confirm ? t(`confirm.${confirm.action}.description`, { name: confirm.entry.name }) : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const c = confirm;
                setConfirm(null);
                if (c) void run(c.action, c.entry);
              }}
            >
              {confirm ? t(`action.${confirm.action}`) : ""}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
