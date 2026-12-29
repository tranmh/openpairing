"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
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
import type { BackupSummary } from "@/lib/offline/backups/store";
import type { BackupsView } from "@/lib/offline/backups/view";
import { cancelRestore, EXPORT_EVERYTHING_URL, requestRestore } from "./backups-api";

const MB = 1_048_576;

/**
 * Offline & Sync → Backups (docs/plans/offline-single-binary.md, Phase 5 A):
 * the local backups the launcher makes, a restore (requested here, carried
 * out at the next start after a confirmation naming what is lost), and
 * "Export everything".
 */
export function BackupsCard({ initial }: { initial: BackupsView }) {
  const t = useTranslations("offlineBackups");
  const format = useFormatter();
  const [view, setView] = useState(initial);
  const [confirm, setConfirm] = useState<BackupSummary | null>(null);
  const [saving, setSaving] = useState(false);
  const at = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });
  const size = (bytes: number) => format.number(bytes / MB, { maximumFractionDigits: 1 }) + " MB";

  async function restore(b: BackupSummary) {
    setSaving(true);
    try {
      const r = await requestRestore(b.id);
      if (!r.ok) {
        toast.error(r.error || t("failed"));
        return;
      }
      setView(r.data.backups);
      toast.success(t("requested"));
    } catch {
      toast.error(t("failed"));
    } finally {
      setSaving(false);
    }
  }

  async function cancel() {
    setSaving(true);
    try {
      const r = await cancelRestore();
      if (!r.ok) {
        toast.error(r.error || t("failed"));
        return;
      }
      setView(r.data.backups);
      toast.success(t("cancelled"));
    } catch {
      toast.error(t("failed"));
    } finally {
      setSaving(false);
    }
  }

  const pending = view.pending ? view.backups.find((b) => b.id === view.pending?.backupId) : undefined;
  return (
    <Card data-testid="sync-backups">
      <CardHeader>
        <CardTitle>{t("card.title")}</CardTitle>
        <CardDescription>{t("card.explain")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {view.pending ? (
          <div role="status" className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:bg-amber-950 dark:text-amber-50" data-testid="sync-backups-pending">
            <p className="font-medium">{t("card.pendingTitle")}</p>
            <p>{t("card.pending", { at: pending ? at(pending.createdAt) : view.pending.backupId })}</p>
            <Button type="button" variant="outline" size="sm" disabled={saving} onClick={cancel} data-testid="sync-backups-cancel">
              {t("card.cancel")}
            </Button>
          </div>
        ) : null}
        {view.backups.length === 0 ? (
          <p className="text-muted-foreground">{t("card.empty")}</p>
        ) : (
          <ul className="divide-y rounded-md border" data-testid="sync-backups-list">
            {view.backups.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 p-2" data-testid="sync-backup" data-backup-id={b.id}>
                <div className="min-w-0">
                  <p className="font-medium">{at(b.createdAt)}</p>
                  <p className="text-muted-foreground">
                    {t(`card.kind.${b.kind === "pre-restore" ? "preRestore" : "start"}`)} · {t("card.version", { version: b.appVersion })} · {t("card.own", { size: size(b.bytesOwn) })}
                    {b.clean ? null : <> · {t("card.unclean")}</>}
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" disabled={saving || view.pending?.backupId === b.id} onClick={() => setConfirm(b)} data-testid="sync-backup-restore">
                  {t("card.restore")}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-muted-foreground" data-testid="sync-backups-disk">
          {t("card.disk", { size: size(view.diskBytes), dir: view.dir })}
        </p>
        <div className="space-y-2 border-t pt-4">
          <p className="font-medium">{t("export.title")}</p>
          <p className="text-muted-foreground">{t("export.explain")}</p>
          <a href={EXPORT_EVERYTHING_URL} download className="inline-flex h-9 items-center rounded-md border px-3 font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2" data-testid="sync-export-everything">
            {t("export.button")}
          </a>
        </div>
      </CardContent>
      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm ? t("confirm.title", { at: at(confirm.createdAt) }) : ""}</AlertDialogTitle>
            <AlertDialogDescription>{confirm ? t("confirm.body", { at: at(confirm.createdAt) }) : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("confirm.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              data-testid="sync-backup-restore-confirm"
              onClick={() => {
                const b = confirm;
                setConfirm(null);
                if (b) void restore(b);
              }}
            >
              {t("confirm.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
