/**
 * Pre-R1 hint on the players / teams pages that the starting order does not
 * (yet) follow the tournament's sort criterion. Informational on purpose:
 * while the field is still being entered an unsorted list is normal, so it is
 * neutral in tone and colour and offers the re-sort inline. The hard
 * "not FIDE-conform" wording belongs to the moment of deciding — the pre-R1
 * dialog's "Continue anyway" — and to the audit record.
 *
 * Pure (no hooks): the caller passes the translated message and action label.
 */

export function shouldShowStartingOrderNotice(args: {
  /** Foreign arbiter (read-only) — cannot act, so nothing is shown. */
  readOnly: boolean;
  hasRounds: boolean;
  /** The type's pre-R1 check covers this list (getSortCheckScope().order). */
  checksOrder: boolean;
  sorted: boolean;
}): boolean {
  return !args.readOnly && !args.hasRounds && args.checksOrder && !args.sorted;
}

export function StartingOrderNotice({
  message,
  actionLabel,
  onAction,
  actionDisabled = false,
  testId,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  testId: string;
}) {
  return (
    <div
      role="status"
      data-testid={testId}
      className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
    >
      <span className="min-w-0 flex-1">{message}</span>
      {onAction && actionLabel ? (
        <button
          type="button"
          className="bg-btn ghost sm"
          onClick={onAction}
          disabled={actionDisabled}
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
