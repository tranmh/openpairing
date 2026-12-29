"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CheckCircle2, RotateCcw } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

interface TournamentStatusControlProps {
  tournamentId: string;
  status: string;
  /** Knockout tournaments manage their own COMPLETED transition. */
  isKnockout: boolean;
  /**
   * A round other than a PENDING placeholder exists. Without one the server
   * refuses to finish the tournament (`checkManualStatusChange`), so "mark
   * finished" is disabled with that reason.
   */
  hasPlayedRound: boolean;
}

/**
 * Manual finish / reopen control. Lets an arbiter explicitly mark a tournament
 * as finished (or reopen a finished one), independent of the automatic
 * round-completion transition. Hidden before play begins (SETUP) and for
 * knockout formats (which decide completion via the bracket winner).
 */
export function TournamentStatusControl({
  tournamentId,
  status,
  isKnockout,
  hasPlayedRound,
}: TournamentStatusControlProps) {
  const [loading, setLoading] = useState(false);
  const t = useTranslations("tournament");
  const tApi = useTranslations("tournamentApi");
  const router = useRouter();

  if (isKnockout || status === "SETUP") return null;

  const isCompleted = status === "COMPLETED";
  const next = isCompleted ? "IN_PROGRESS" : "COMPLETED";
  const finishRefused = !isCompleted && !hasPlayedRound;

  async function handleClick() {
    setLoading(true);
    try {
      const res = await apiFetch(`/api/tournaments/${tournamentId}`, {
        method: "PUT",
        body: { action: "setStatus", status: next },
        parse: "none",
      });
      if (res.ok) {
        toast.success(
          isCompleted ? t("reopenSuccess") : t("finishSuccess"),
        );
        router.refresh();
      } else {
        toast.error(res.error || t("statusChangeError"));
      }
    } catch {
      toast.error(t("statusChangeError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={loading || finishRefused}
        onClick={handleClick}
        aria-describedby={finishRefused ? "tournament-status-control-reason" : undefined}
      >
        {isCompleted ? (
          <RotateCcw className="mr-2 h-4 w-4" />
        ) : (
          <CheckCircle2 className="mr-2 h-4 w-4" />
        )}
        {isCompleted ? t("reopenTournament") : t("markFinished")}
      </Button>
      {finishRefused && (
        <p id="tournament-status-control-reason" className="mt-1 text-xs text-muted-foreground">
          {tApi("completeNeedsPlayedRound")}
        </p>
      )}
    </>
  );
}
