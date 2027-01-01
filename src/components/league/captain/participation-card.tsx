"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmTeamParticipation } from "./captain-api";

/**
 * The team's participation confirmation on the captain page (league WTO
 * port, phase 3): the state, the season's deadline and — for a captain or
 * deputy — the button. A refusal (after the deadline, too few regulars on the
 * team's list: SVW WTO § 12 (1)) is shown as the server's text.
 */
export function ParticipationCard({
  teamId,
  participation,
}: {
  teamId: string;
  participation: { confirmedAt: string | null; deadline: string | null; canConfirm: boolean };
}) {
  const t = useTranslations("captain");
  const format = useFormat();
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const confirmed = participation.confirmedAt !== null;

  async function toggle() {
    setWorking(true);
    const r = await confirmTeamParticipation(teamId, !confirmed);
    setWorking(false);
    if (!r.ok) {
      toast.error(r.error || t("participationFailed"));
      return;
    }
    toast.success(t("participationSaved"));
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid="captain-participation">
      <div>
        <p data-testid="captain-participation-state">
          {confirmed
            ? t("participationConfirmed", { at: format.date(participation.confirmedAt!) })
            : t("participationOpen")}
        </p>
        {participation.deadline && (
          <p className="text-xs text-muted-foreground">{t("participationDeadline", { date: format.date(participation.deadline) })}</p>
        )}
      </div>
      {participation.canConfirm && (
        <Button type="button" size="sm" variant="outline" disabled={working} onClick={() => void toggle()} data-testid="captain-participation-toggle">
          {confirmed ? t("participationWithdraw") : t("participationConfirm")}
        </Button>
      )}
    </div>
  );
}
