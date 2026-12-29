"use client";

import { useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { blockOf, type WorkaroundPayload } from "@/components/blocks/blocks-logic";
import { importBackupAsNewTournament, restoreFromUpload } from "./restore-backup-api";
import { showRestoreNotes } from "./restore-notes";

/** The block workarounds this dialog performs (RESTORE_TEST_COPY_OVER_REAL, RESTORE_OTHER_TOURNAMENT). */
const RESTORE_ACTIONS = ["importAsNewTournament"] as const;

export function RestoreBackupDialog({ tournamentId }: { tournamentId: string }) {
  const tt = useTranslations("tournament");
  const tc = useTranslations("common");
  const tn = useTranslations("restoreNotes");
  const blocked = useBlockedAction();
  /** The refused file's JSON, kept for the workaround's import. */
  const blockedData = useRef<unknown>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ name: string; players: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);
    setError(null);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target?.result as string);
        setPreview({
          name: data.tournament?.name ?? "Unknown",
          players: data.players?.length ?? 0,
        });
      } catch {
        setError(tt("invalidJsonFile"));
        setPreview(null);
      }
    };
    reader.readAsText(f);
  }

  async function handleRestore() {
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const res = await restoreFromUpload(tournamentId, data);
      if (res.ok) {
        setFile(null);
        setPreview(null);
        showRestoreNotes(res.data?.restoreNotes, tn);
        router.refresh();
      } else {
        // An explained block (a test copy's backup over a real tournament;
        // another tournament's backup): the dialog says why and offers the
        // import as a new tournament, or — where it may be accepted — the
        // restore again with the block acknowledged.
        const block = res.status === 409 ? blockOf(res.body) : null;
        if (block) {
          blockedData.current = data;
          blocked.present({ block, sent: [], retry: (acks) => retryRestore(data, acks) });
          return;
        }
        setError(res.error || tc("actionFailed"));
      }
    } catch {
      setError(tt("failedToReadFile"));
    } finally {
      setLoading(false);
    }
  }

  /** The restore resent with the accepted blocks (RESTORE_OTHER_TOURNAMENT). */
  async function retryRestore(data: unknown, acks: string[]) {
    const res = await restoreFromUpload(tournamentId, data, acks);
    if (res.ok) {
      setFile(null);
      setPreview(null);
      showRestoreNotes(res.data?.restoreNotes, tn);
      router.refresh();
      return;
    }
    const block = res.status === 409 ? blockOf(res.body) : null;
    if (block) {
      blocked.present({ block, sent: acks, retry: (next) => retryRestore(data, next) });
      return;
    }
    toast.error(res.error || tc("actionFailed"));
  }

  /** The block's workaround: import the same file as a new tournament. */
  async function handleWorkaround(workaround: WorkaroundPayload) {
    if (workaround.id !== "importAsNewTournament" || blockedData.current === null) return;
    blocked.dismiss();
    const res = await importBackupAsNewTournament({ data: blockedData.current });
    if (!res.ok) {
      toast.error(res.error || tc("actionFailed"));
      return;
    }
    router.push(`/tournaments/${res.data.id}`);
    router.refresh();
  }

  return (
    <>
      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={blocked.accept}
        onCancel={blocked.dismiss}
        onWorkaround={handleWorkaround}
        actionIds={RESTORE_ACTIONS}
      />
      <AlertDialog>
        <AlertDialogTrigger
          render={<Button variant="outline" />}
        >
          <RotateCcw className="mr-2 h-4 w-4" />
          {tt("restoreBackup")}
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tt("restoreBackupTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tt("restoreBackupDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-4">
            <input
              ref={fileRef}
              type="file"
              accept=".json"
              aria-label={tt("backupFileLabel")}
              onChange={handleFileChange}
              className="text-sm"
            />
            {preview && (
              <div className="mt-3 rounded-md border p-3 text-sm">
                <p><strong>{tt("importBackupTournament")}</strong> {preview.name}</p>
                <p><strong>{tt("importBackupPlayers")}</strong> {preview.players}</p>
              </div>
            )}
            {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleRestore} disabled={!file || loading}>
              {loading ? tt("restoring") : tt("restoreBackup")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
