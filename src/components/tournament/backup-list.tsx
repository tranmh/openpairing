"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Download, Trash2, RotateCcw, Plus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { SectionHelp } from "@/components/ui/section-help";
import { apiFetch } from "@/lib/client/api-fetch";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { blockOf, type WorkaroundPayload } from "@/components/blocks/blocks-logic";
import { importBackupAsNewTournament, restoreStoredBackup } from "./restore-backup-api";
import { showRestoreNotes } from "./restore-notes";

/** The block workarounds this list performs (RESTORE_TEST_COPY_OVER_REAL). */
const RESTORE_ACTIONS = ["importAsNewTournament"] as const;

type Backup = {
  id: string;
  trigger: string;
  roundNumber: number | null;
  createdAt: string;
};

const TRIGGER_LABELS: Record<string, string> = {
  PAIRING_GENERATION: "pairingGeneration",
  PAIRING_REGENERATED: "pairingRegenerated",
  PAIRING_EDITED: "pairingEdited",
  RESULT_OVERRIDDEN: "resultOverridden",
  ROUND_DELETION: "roundDeletion",
  BULK_PLAYER_IMPORT: "bulkPlayerImport",
  TYPE_CONVERSION: "typeConversion",
  BEFORE_RESTORE: "beforeRestore",
  BEFORE_SWT_OVERWRITE: "beforeSwtOverwrite",
  BEFORE_SYNC_PUSH: "beforeSyncPush",
  MANUAL: "manual",
  BLOCK_OVERRIDE: "blockOverride",
  ROUND_FORCE_COMPLETED: "roundForceCompleted",
};

export function BackupList({
  tournamentId,
  tournamentName,
}: {
  tournamentId: string;
  tournamentName: string;
}) {
  const t = useTranslations("backups");
  const tc = useTranslations("common");
  const th = useTranslations("arbiterHelp");
  const tn = useTranslations("restoreNotes");
  const format = useFormat();
  const router = useRouter();
  const [backups, setBackups] = useState<Backup[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const blocked = useBlockedAction();
  /** The refused backup, kept for the workaround's import. */
  const blockedBackupId = useRef<string | null>(null);

  const fetchBackups = useCallback(async () => {
    try {
      const res = await apiFetch<Backup[]>(`/api/tournaments/${tournamentId}/backups`, {
        errorBody: "skip",
      });
      if (res.ok) {
        setBackups(res.data);
      }
    } finally {
      setLoading(false);
    }
  }, [tournamentId]);

  useEffect(() => {
    fetchBackups();
  }, [fetchBackups]);

  async function handleCreateManual() {
    setActionLoading("create");
    try {
      const res = await apiFetch(`/api/tournaments/${tournamentId}/backups`, {
        method: "POST",
        parse: "none",
        errorBody: "strict",
      });
      if (!res.ok) {
        toast.error(res.error || t("createFailed"));
        return;
      }
      toast.success(t("createSuccess"));
      await fetchBackups();
    } finally {
      setActionLoading(null);
    }
  }

  async function handleDownload(backupId: string) {
    const link = document.createElement("a");
    link.href = `/api/tournaments/${tournamentId}/backups/${backupId}`;
    link.download = `${tournamentName.replace(/[^a-zA-Z0-9]/g, "_")}_backup.json`;
    link.click();
  }

  async function handleRestore(backupId: string) {
    setActionLoading(backupId);
    try {
      const res = await restoreStoredBackup(tournamentId, backupId);
      if (!res.ok) {
        // An explained block (a test copy's backup over a real tournament):
        // the dialog says why and offers the import as a new tournament.
        const block = res.status === 409 ? blockOf(res.body) : null;
        if (block) {
          blockedBackupId.current = backupId;
          blocked.present({ block, sent: [], retry: async () => {} });
          return;
        }
        toast.error(res.error || t("restoreFailed"));
        return;
      }
      toast.success(t("restoreSuccess"));
      showRestoreNotes(res.data?.restoreNotes, tn);
      router.refresh();
      await fetchBackups();
    } finally {
      setActionLoading(null);
    }
  }

  /** The block's workaround: import the refused backup as a new tournament. */
  async function handleWorkaround(workaround: WorkaroundPayload) {
    const backupId = blockedBackupId.current;
    if (workaround.id !== "importAsNewTournament" || !backupId) return;
    blocked.dismiss();
    const res = await importBackupAsNewTournament({ tournamentId, backupId });
    if (!res.ok) {
      toast.error(res.error || tc("actionFailed"));
      return;
    }
    router.push(`/tournaments/${res.data.id}`);
    router.refresh();
  }

  async function handleDelete(backupId: string) {
    setActionLoading(backupId);
    try {
      const res = await apiFetch(
        `/api/tournaments/${tournamentId}/backups/${backupId}`,
        { method: "DELETE", parse: "none", errorBody: "strict" },
      );
      if (!res.ok) {
        toast.error(res.error || t("deleteFailed"));
        return;
      }
      toast.success(t("deleteSuccess"));
      await fetchBackups();
    } finally {
      setActionLoading(null);
    }
  }

  function formatTrigger(trigger: string) {
    const key = TRIGGER_LABELS[trigger];
    return key ? t(`trigger.${key}`) : trigger;
  }

  return (
    <div className="bg-form-card" style={{ marginBottom: 0 }}>
      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={blocked.accept}
        onCancel={blocked.dismiss}
        onWorkaround={handleWorkaround}
        actionIds={RESTORE_ACTIONS}
      />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 14,
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <h2 style={{ margin: 0 }}>{t("title")}</h2>
        <button
          type="button"
          className="bg-btn acc sm"
          onClick={handleCreateManual}
          disabled={actionLoading === "create"}
          title={th("backups.createBackup")}
        >
          {actionLoading === "create" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          {t("createBackup")}
        </button>
      </div>
      <SectionHelp text={th("backups.section")} />
      <div>
        {loading ? (
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              padding: "32px 0",
            }}
          >
            <Loader2 className="h-6 w-6 animate-spin" style={{ color: "var(--bg-muted)" }} />
          </div>
        ) : backups.length === 0 ? (
          <p
            className="center"
            style={{ color: "var(--bg-muted)", padding: "32px 0" }}
          >
            {t("noBackups")}
          </p>
        ) : (
          <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
            <table className="bg-table">
              <thead>
                <tr>
                  <th>{t("date")}</th>
                  <th>{t("trigger.label")}</th>
                  <th>{t("round")}</th>
                  <th className="right">{t("actions")}</th>
                </tr>
              </thead>
              <tbody>
                {backups.map((backup) => (
                  <tr key={backup.id}>
                    <td className="mono" style={{ fontSize: "0.75rem" }}>
                      {format.dateTime(backup.createdAt)}
                    </td>
                    <td>{formatTrigger(backup.trigger)}</td>
                    <td className="num">{backup.roundNumber ?? "-"}</td>
                    <td className="right">
                      <div
                        style={{
                          display: "inline-flex",
                          justifyContent: "flex-end",
                          gap: 4,
                        }}
                      >
                        <button
                          type="button"
                          className="bg-btn ghost sm"
                          onClick={() => handleDownload(backup.id)}
                          title={t("download")}
                          aria-label={t("download")}
                        >
                          <Download className="h-4 w-4" />
                        </button>

                        <AlertDialog>
                          <AlertDialogTrigger
                            render={
                              <button
                                type="button"
                                className="bg-btn ghost sm"
                                title={t("restore")}
                                aria-label={t("restore")}
                                disabled={actionLoading === backup.id}
                              />
                            }
                          >
                            <RotateCcw className="h-4 w-4" />
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                {t("confirmRestore")}
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                {t("confirmRestoreDescription")}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => handleRestore(backup.id)}
                              >
                                {t("restore")}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>

                        <AlertDialog>
                          <AlertDialogTrigger
                            render={
                              <button
                                type="button"
                                className="bg-btn ghost sm"
                                title={t("delete")}
                                aria-label={t("delete")}
                                disabled={actionLoading === backup.id}
                                style={{ color: "var(--bg-err)" }}
                              />
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                {t("confirmDelete")}
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                {t("confirmDeleteDescription")}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => handleDelete(backup.id)}
                              >
                                {t("delete")}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
