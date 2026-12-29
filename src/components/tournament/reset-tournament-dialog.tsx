"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, RotateCcw } from "lucide-react";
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
  autoBackup: boolean;
  players: number;
  teams: number;
  rounds: number;
  pairings: number;
  results: number;
  teamPairings: number;
};

export function ResetTournamentDialog({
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
    }
  }

  const matches = summary !== null && typed === summary.publicSlug;

  async function handleReset() {
    if (!summary) return;
    try {
      const res = await apiFetch(`/api/tournaments/${tournamentId}/reset`, {
        method: "POST",
        body: { confirmSlug: summary.publicSlug },
        parse: "none",
        errorBody: "lenient",
      });
      if (!res.ok) {
        toast.error(res.error || t("resetFailed"));
        return;
      }
      toast.success(t("resetSuccess"));
      router.refresh();
    } catch {
      toast.error(t("resetFailed"));
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger
        render={
          <Button variant="destructive">
            <RotateCcw className="mr-2 h-4 w-4" />
            {t("resetButton")}
          </Button>
        }
      />
      <AlertDialogContent className="data-[size=default]:sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("resetDialogTitle", { name: tournamentName })}
          </AlertDialogTitle>
          <AlertDialogDescription>{t("resetDescription")}</AlertDialogDescription>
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
                {t("resetImpact", {
                  rounds: summary.rounds,
                  pairings: summary.pairings + summary.teamPairings,
                  results: summary.results,
                  players: summary.players,
                  teams: summary.teams,
                })}
              </p>
              {!summary.autoBackup && (
                <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
                  {t("autoBackupDisabledWarning")}
                </p>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="reset-slug-confirm">{t("resetTypeSlug")}</Label>
                <code className="block rounded-sm bg-muted px-2 py-1 font-mono text-sm">
                  {summary.publicSlug}
                </code>
                <Input
                  id="reset-slug-confirm"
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
            </>
          )}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!matches}
            onClick={handleReset}
          >
            {t("resetConfirmButton")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
