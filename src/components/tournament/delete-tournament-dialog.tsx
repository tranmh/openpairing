"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Download, Loader2, Trash2 } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/client/api-fetch";

type Summary = {
  publicSlug: string;
  players: number;
  teams: number;
  rounds: number;
  pairings: number;
  teamPairings: number;
  registrations: number;
  backups: number;
};

export function DeleteTournamentDialog({
  tournamentId,
  tournamentName,
}: {
  tournamentId: string;
  tournamentName: string;
}) {
  const t = useTranslations("tournament.dangerZone");
  const tc = useTranslations("common");
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [typed, setTyped] = useState("");
  const [hasDownloaded, setHasDownloaded] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<Summary>(`/api/tournaments/${tournamentId}/impact-summary`, {
          errorBody: "skip",
        });
        if (!res.ok) return;
        const data = res.data;
        if (!cancelled) setSummary(data);
      } catch {
        // leave summary null; dialog will keep showing the spinner
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, tournamentId]);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setSummary(null);
      setTyped("");
      setHasDownloaded(false);
    }
  }

  const matches = summary !== null && typed === summary.publicSlug;

  function handleDownload() {
    const link = document.createElement("a");
    link.href = `/api/tournaments/${tournamentId}/export/backup`;
    link.download = `${tournamentName.replace(/[^a-zA-Z0-9]/g, "_")}_backup.json`;
    link.click();
    setHasDownloaded(true);
  }

  async function handleDelete() {
    if (!summary) return;
    try {
      const res = await apiFetch(
        `/api/tournaments/${tournamentId}?confirmSlug=${encodeURIComponent(summary.publicSlug)}`,
        { method: "DELETE", parse: "none", errorBody: "lenient" },
      );
      if (!res.ok) {
        toast.error(res.error || t("deleteFailed"));
        return;
      }
      toast.success(t("deleteSuccess"));
      router.push("/tournaments");
    } catch {
      toast.error(t("deleteFailed"));
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger
        render={
          <Button variant="destructive">
            <Trash2 className="mr-2 h-4 w-4" />
            {t("deleteButton")}
          </Button>
        }
      />
      <AlertDialogContent className="data-[size=default]:sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("deleteDialogTitle", { name: tournamentName })}
          </AlertDialogTitle>
          <AlertDialogDescription>{t("deleteDescription")}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-3 text-sm">
          {summary === null ? (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {tc("loading")}
            </div>
          ) : (
            <>
              <p className="rounded-md bg-destructive/10 p-3 text-destructive">
                {t("deleteImpact", {
                  players: summary.players,
                  rounds: summary.rounds,
                  pairings: summary.pairings + summary.teamPairings,
                  backups: summary.backups,
                })}
              </p>

              <div className="space-y-2">
                <p className="font-medium">{t("deleteDownloadFirst")}</p>
                <Button
                  type="button"
                  variant={hasDownloaded ? "outline" : "default"}
                  onClick={handleDownload}
                  className="w-full"
                >
                  <Download className="mr-2 h-4 w-4" />
                  {t("deleteDownloadButton")}
                </Button>
                {hasDownloaded && (
                  <p className="text-xs text-muted-foreground">
                    {t("deleteDownloadedHint")}
                  </p>
                )}
              </div>

              {hasDownloaded && (
                <div className="space-y-1.5">
                  <Label htmlFor="delete-slug-confirm">
                    {t("deleteTypeSlug")}
                  </Label>
                  <code className="block rounded-sm bg-muted px-2 py-1 font-mono text-sm">
                    {summary.publicSlug}
                  </code>
                  <Input
                    id="delete-slug-confirm"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    placeholder={summary.publicSlug}
                    autoComplete="off"
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                  />
                  {typed.length > 0 && !matches && (
                    <p className="text-xs text-destructive">{t("slugMismatch")}</p>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!hasDownloaded || !matches}
            onClick={handleDelete}
          >
            {t("deleteConfirmButton")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
