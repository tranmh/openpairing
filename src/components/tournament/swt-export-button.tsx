"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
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
} from "@/components/ui/alert-dialog";
import { checkSwtExport, swtExportUrl, type SwtExportCheck } from "./swt-export-api";
import { displayedSwtNotes, type SwtDisplayedNoteCode } from "./swt-export-logic";

const NOTE_LABEL_KEYS: Record<SwtDisplayedNoteCode, string> = {
  TEXT_TRUNCATED: "exportSwtNoteTruncated",
  TEXT_FOLDED: "exportSwtNoteFolded",
  NOT_REPRESENTABLE: "exportSwtNoteNotRepresentable",
  INFERRED_ENCODING: "exportSwtNoteInferred",
};

/**
 * "Export SWT" (docs/plans/swt-team-and-export.md, Phase 5): a SwissChess
 * `.SWT` file of the tournament or of one pipeline stage. The export is
 * experimental (proven by re-import only), so the button always asks the
 * route first (`?check=1`) and shows a dialog: the experimental notice (which
 * also stands for the always-present UNPROVEN_FIELDS note), the notes that
 * matter to an arbiter (texts cut or changed, data the format cannot hold,
 * inferred encodings) and the Download button. A failed check (e.g. a
 * knockout stage) is the server's message as a toast — nothing downloads.
 */
export function SwtExportButton({
  tournamentId,
  stageId,
  label,
  title,
}: {
  tournamentId: string;
  /** A pipeline stage (required there, as for TRF). */
  stageId?: string;
  label: string;
  title: string;
}) {
  const t = useTranslations("tournament");
  const tc = useTranslations("common");
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<SwtExportCheck | null>(null);

  async function handleClick() {
    setChecking(true);
    try {
      const res = await checkSwtExport({ tournamentId, stageId });
      if (!res.ok) {
        toast.error(res.error || t("exportSwtCheckFailed"));
        return;
      }
      setCheck(res.data);
    } catch {
      toast.error(t("exportSwtCheckFailed"));
    } finally {
      setChecking(false);
    }
  }

  function download() {
    window.location.assign(swtExportUrl({ tournamentId, stageId }));
  }

  const files = (check?.files ?? []).map((file) => ({ ...file, shown: displayedSwtNotes(file.notes) }));
  const zip = files.length > 1 || files.some((file) => file.group);
  const anyNotes = files.some((file) => file.shown.length > 0);

  return (
    <>
      <Button
        variant="outline"
        title={title}
        onClick={handleClick}
        disabled={checking}
        aria-busy={checking}
        data-testid="swt-export-button"
      >
        {label}
      </Button>
      <AlertDialog
        open={check !== null}
        onOpenChange={(open) => {
          if (!open) setCheck(null);
        }}
      >
        <AlertDialogContent className="data-[size=default]:sm:max-w-lg" data-testid="swt-export-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("exportSwtTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("exportSwtExperimental")}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="min-w-0 space-y-3 break-words text-sm">
            {zip && <p>{t("exportSwtZip")}</p>}
            {anyNotes ? (
              <>
                <p className="font-medium">{t("exportSwtNotes")}</p>
                <div
                  className="max-h-60 space-y-3 overflow-y-auto rounded-md border p-2"
                  role="region"
                  aria-label={t("exportSwtNotes")}
                  tabIndex={0}
                >
                  {files
                    .filter((file) => file.shown.length > 0)
                    .map((file) => (
                      <div key={file.fileName} className="space-y-1">
                        {file.group && (
                          <p className="font-medium">{t("exportSwtGroup", { group: file.group })}</p>
                        )}
                        <ul className="list-disc space-y-1 pl-5">
                          {file.shown.map((note) => (
                            <li key={note.code}>
                              {t(NOTE_LABEL_KEYS[note.code])}
                              {note.messages.map((message) => (
                                <span key={message} className="block text-xs text-muted-foreground">
                                  {message}
                                </span>
                              ))}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                </div>
              </>
            ) : (
              <p>{t("exportSwtNoNotes")}</p>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={download} data-testid="swt-export-download">
              {t("exportSwtDownload")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
