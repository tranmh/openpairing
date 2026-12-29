import { formatDateShortMonth } from "@/lib/date-format";

interface ReportHeaderProps {
  tournamentName: string;
  tournamentType: string;
  dateFrom: Date | null;
  dateTo: Date | null;
  location: string | null;
  reportTitle: string;
}

const TYPE_LABELS: Record<string, string> = {
  SWISS: "Swiss System",
  ROUND_ROBIN: "Round Robin",
  SWISS_TEAM: "Team Swiss",
  RR_TEAM: "Team Round Robin",
};

export function ReportHeader({
  tournamentName,
  tournamentType,
  dateFrom,
  dateTo,
  location,
  reportTitle,
}: ReportHeaderProps) {
  const dateStr = dateFrom
    ? dateTo && dateTo.getTime() !== dateFrom.getTime()
      ? `${formatDateShortMonth(dateFrom)} – ${formatDateShortMonth(dateTo)}`
      : formatDateShortMonth(dateFrom)
    : null;

  return (
    <div className="report-header mb-6">
      <h1 className="text-2xl font-bold">{tournamentName}</h1>
      <div className="text-sm text-muted-foreground space-x-3">
        <span>{TYPE_LABELS[tournamentType] ?? tournamentType}</span>
        {dateStr && <span>{dateStr}</span>}
        {location && <span>{location}</span>}
      </div>
      <h2 className="text-lg font-semibold mt-2">{reportTitle}</h2>
    </div>
  );
}
