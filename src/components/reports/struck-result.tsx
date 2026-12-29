/**
 * A result the league regulation strikes (a withdrawn team's match,
 * `loadStruckTeamIds`): shown in parentheses and struck through, with its
 * meaning for screen readers, and the legend under the table. One rendering
 * for the dashboard reports, the public crosstable page and the kiosk.
 * Server- and client-safe: the labels are passed in.
 */
export function StruckText({ text, struck, label }: { text: string; struck?: boolean; label: string }) {
  if (!struck) return <>{text}</>;
  return (
    <s className="text-muted-foreground" title={label} data-struck="true">
      {text}
      <span className="sr-only"> ({label})</span>
    </s>
  );
}

export function StruckLegend({ show, text }: { show: boolean; text: string }) {
  if (!show) return null;
  return (
    <p className="text-xs text-muted-foreground mt-2" data-testid="struck-legend">
      {text}
    </p>
  );
}

/**
 * A team crosstable cell's results: the plain joined text when none is struck
 * (the markup every surface printed before), else each result on its own with
 * the struck ones marked.
 */
export function TeamCrosstableResults({
  results,
  format,
  label,
}: {
  results: readonly { homeScore: number; awayScore: number; struck?: boolean }[];
  format: (r: { homeScore: number; awayScore: number; struck?: boolean }) => string;
  label: string;
}) {
  if (!results.some((r) => r.struck)) return <>{results.map(format).join(" ")}</>;
  return (
    <>
      {results.map((r, k) => (
        <span key={k}>
          {k > 0 ? " " : ""}
          <StruckText text={format(r)} struck={r.struck} label={label} />
        </span>
      ))}
    </>
  );
}
