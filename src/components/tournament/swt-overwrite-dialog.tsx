"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { runWithBlocks, useBlockedAction } from "@/components/blocks/use-blocked-action";
import type { WorkaroundPayload } from "@/components/blocks/blocks-logic";
import { importSwtFile } from "./swt-import-api";
import { applySwtOverwrite, previewSwtOverwrite, type SwtOverwritePreview } from "./swt-overwrite-api";
import { acksOf, lastUpdatedLabel, refusalOf, type SwtRefusal } from "./swt-overwrite-logic";
import { SwtFileHelp } from "./swt-file-help";
import { SwtRefusalPanel } from "./swt-refusal";
import { SwtOverwriteReport } from "./swt-overwrite-report";

/** The block workarounds this dialog performs. */
const OVERWRITE_ACTIONS = ["importSwtAsNewTournament"] as const;

/**
 * "Update from SWT" (docs/plans/jonas-swt-overwrite-remarks-age-class.md, A5):
 * the arbiter picks the tournament's SwissChess file; the dialog shows the
 * change report (`?preview=1`, nothing written) or the explained refusal,
 * and "Update" sends the file with every confirmation the report listed.
 * The server plans again under its locks: a change meanwhile comes back as
 * a block (BlockedActionDialog) or a refusal, never as a silent write.
 */
export function SwtOverwriteDialog({
  tournamentId,
  lastSyncedAt,
  label,
}: {
  tournamentId: string;
  /** ISO time of the last update from the file (a mirror), else null. */
  lastSyncedAt?: string | null;
  /** Button text; default "Update from SWT". */
  label?: string;
}) {
  const t = useTranslations("swtOverwrite");
  const locale = useLocale();
  const lastUpdated = lastUpdatedLabel(lastSyncedAt, locale);
  const tc = useTranslations("common");
  const router = useRouter();
  const blocked = useBlockedAction();

  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<SwtOverwritePreview | null>(null);
  const [refusal, setRefusal] = useState<SwtRefusal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function reset() {
    setFile(null);
    setPreview(null);
    setRefusal(null);
    setError(null);
    setLoading(false);
  }

  async function handleFile(next: File | null) {
    reset();
    setFile(next);
    if (!next) return;
    setLoading(true);
    try {
      const res = await previewSwtOverwrite(tournamentId, next);
      if (res.ok) setPreview(res.data);
      else {
        const explained = refusalOf(res.body, res.error ?? tc("actionFailed"));
        if (explained) setRefusal(explained);
        else setError(res.error ?? tc("actionFailed"));
      }
    } catch {
      setError(t("failedRead"));
    } finally {
      setLoading(false);
    }
  }

  async function handleUpdate() {
    if (!file || !preview) return;
    setLoading(true);
    try {
      await runWithBlocks(
        (acks) => applySwtOverwrite(tournamentId, file, acks),
        {
          onSuccess: (data) => {
            toast.success(data.unchanged ? t("unchanged") : t("updated"), {
              description: data.unchanged ? undefined : t("backupSaved"),
            });
            setOpen(false);
            reset();
            router.refresh();
          },
          onError: (res) => {
            const explained = refusalOf(res.body, res.error ?? tc("actionFailed"));
            if (explained) {
              setPreview(null);
              setRefusal(explained);
            } else setError(res.error ?? tc("actionFailed"));
          },
        },
        blocked.present,
        acksOf(preview.confirmations),
      );
    } catch {
      setError(t("failedRead"));
    } finally {
      setLoading(false);
    }
  }

  /** The block's workaround: import the same file as a new tournament. */
  async function handleWorkaround(workaround: WorkaroundPayload) {
    if (workaround.id !== "importSwtAsNewTournament" || !file) return;
    blocked.dismiss();
    const res = await importSwtFile({ file, ratedFide: false, ratedNational: false, typeOverride: "" });
    if (!res.ok) {
      toast.error(res.error || tc("actionFailed"));
      return;
    }
    router.push(`/tournaments/${res.data.id}`);
    router.refresh();
  }

  const canUpdate = Boolean(file && preview && !preview.unchanged && !loading);

  return (
    <>
      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={blocked.accept}
        onCancel={blocked.dismiss}
        onWorkaround={handleWorkaround}
        actionIds={OVERWRITE_ACTIONS}
      />
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) reset();
        }}
      >
        <AlertDialogTrigger render={<Button variant="outline" />}>
          <FileUp className="mr-2 h-4 w-4" />
          {label ?? t("button")}
        </AlertDialogTrigger>
        <AlertDialogContent className="max-h-[90vh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("description")}</AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-4 py-2">
            {lastUpdated && <p className="text-sm text-muted-foreground">{t("lastUpdated", { time: lastUpdated })}</p>}
            <SwtFileHelp update />
            <input
              type="file"
              accept=".swt,.SWT"
              aria-label={t("fileLabel")}
              onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
              className="text-sm"
            />
            {loading && !preview && <p className="text-sm text-muted-foreground" role="status">{t("reading")}</p>}
            {refusal && (
              <>
                <SwtRefusalPanel refusal={refusal} />
                {refusal.workarounds.some((w) => w.id === "importSwtAsNewTournament") && (
                  <Button variant="outline" onClick={() => handleWorkaround({ id: "importSwtAsNewTournament", kind: "action", label: "" })}>
                    {t("importAsNew")}
                  </Button>
                )}
              </>
            )}
            {preview && preview.unchanged && <p className="text-sm" role="status">{t("nothingNew")}</p>}
            {preview && !preview.unchanged && (
              <SwtOverwriteReport report={preview.report} confirmations={preview.confirmations} warningCount={preview.warnings.length} />
            )}
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            {/* A plain button: the dialog stays open to show a refusal or a block. */}
            <Button onClick={handleUpdate} disabled={!canUpdate}>
              {loading && preview ? t("updating") : t("update")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
