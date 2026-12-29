import { ReportHeader } from "./report-header";
import { useTranslations } from "next-intl";
import { formatDateShortMonth } from "@/lib/date-format";

interface ArbiterReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
    federation: string | null;
    timeControl: string | null;
    timeControlType: string | null;
    rounds: number;
    chiefArbiter: string | null;
    chiefArbiterFideId: string | null;
    deputyChiefArbiter: string | null;
    arbiters: string | null;
  };
  playerCount: number;
  fideRatedCount: number;
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-6">
      <h3 className="text-base font-semibold mb-3 border-b pb-1">{title}</h3>
      {children}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex text-sm py-1">
      <span className="w-48 shrink-0 font-medium">{label}</span>
      <span>{value ?? "—"}</span>
    </div>
  );
}

export function ArbiterReport({
  tournament,
  playerCount,
  fideRatedCount,
}: ArbiterReportProps) {
  const ta = useTranslations("arbiterReport");
  const t = useTranslations("it3");
  const ts = useTranslations("statistics");
  const ttc = useTranslations("timeControlType");
  const ttt = useTranslations("tournamentType");
  const dateFromStr = tournament.dateFrom
    ? formatDateShortMonth(tournament.dateFrom)
    : null;
  const dateToStr = tournament.dateTo ? formatDateShortMonth(tournament.dateTo) : null;

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={ta("title")}
      />

      {/* 1. Tournament Details */}
      <Section title="1. Tournament Details">
        <Field label={t("tournamentName")} value={tournament.name} />
        <Field label={t("dateFrom")} value={dateFromStr} />
        <Field label={t("dateTo")} value={dateToStr} />
        <Field label={t("location")} value={tournament.location} />
        <Field label={t("federation")} value={tournament.federation} />
        <Field
          label={t("tournamentSystem")}
          value={ttt(tournament.type)}
        />
        <Field label={t("timeControl")} value={tournament.timeControl} />
        <Field
          label={t("category")}
          value={
            tournament.timeControlType
              ? ttc(tournament.timeControlType)
              : null
          }
        />
        <Field label={t("numberOfPlayers")} value={String(playerCount)} />
        <Field label={t("numberOfRounds")} value={String(tournament.rounds)} />
        <Field label={ts("fideRated")} value={String(fideRatedCount)} />
      </Section>

      {/* 2. Arbiter Details */}
      <Section title="2. Arbiter Details">
        <Field label={ta("name")} value={tournament.chiefArbiter} />
        <Field label="FIDE ID" value={tournament.chiefArbiterFideId} />
        <Field label={ta("federation")} value={tournament.federation} />
        <Field label={ta("role")} value={t("chiefArbiter")} />
      </Section>

      {/* 3. Certification */}
      <Section title="3. Certification">
        <div className="mt-8 space-y-8">
          <div className="flex items-end gap-4">
            <span className="text-sm font-medium w-48 shrink-0">
              Arbiter Signature
            </span>
            <div className="flex-1 border-b border-foreground" />
          </div>
          <div className="flex items-end gap-4">
            <span className="text-sm font-medium w-48 shrink-0">
              Federation Official
            </span>
            <div className="flex-1 border-b border-foreground" />
          </div>
          <div className="flex items-end gap-4">
            <span className="text-sm font-medium w-48 shrink-0">Date</span>
            <div className="flex-1 border-b border-foreground" />
          </div>
        </div>
      </Section>
    </div>
  );
}
