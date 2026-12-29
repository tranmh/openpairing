"use client";

import { useTranslations } from "next-intl";
import { ResetTournamentDialog } from "./reset-tournament-dialog";
import { DeleteTournamentDialog } from "./delete-tournament-dialog";

export function DangerZone({
  tournamentId,
  tournamentName,
}: {
  tournamentId: string;
  tournamentName: string;
}) {
  const t = useTranslations("tournament.dangerZone");

  return (
    <section className="mt-12 rounded-lg border border-destructive/40">
      <div className="border-b border-destructive/40 bg-destructive/5 px-4 py-3">
        <h2 className="font-heading text-base font-medium text-destructive">
          {t("title")}
        </h2>
      </div>
      <div className="divide-y divide-destructive/20">
        <Row
          title={t("resetTitle")}
          description={t("resetDescription")}
          action={
            <ResetTournamentDialog
              tournamentId={tournamentId}
              tournamentName={tournamentName}
            />
          }
        />
        <Row
          title={t("deleteTitle")}
          description={t("deleteDescription")}
          action={
            <DeleteTournamentDialog
              tournamentId={tournamentId}
              tournamentName={tournamentName}
            />
          }
        />
      </div>
    </section>
  );
}

function Row({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );
}
