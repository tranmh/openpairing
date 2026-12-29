import Link from "next/link";

/**
 * Compute the CSS class for a single round tab/chip from its OWN status and
 * whether it is the selected round — independent of which round is selected.
 *
 * Status drives the colour so a later, already-paired round stays highlighted
 * (amber) even while an earlier round is selected:
 *   - COMPLETED            → "done"  (green)
 *   - PAIRED / IN_PROGRESS → "paired" (amber)
 *   - otherwise (PENDING)  → no status colour
 * Selection adds "on", which the stylesheet renders as a distinct outline so
 * the current tab is still recognisable on top of its status colour.
 */
export function roundChipClass(opts: {
  selected: boolean;
  status?: string;
}): string {
  const classes = ["r"];
  if (opts.selected) classes.push("on");
  if (opts.status === "COMPLETED") classes.push("done");
  else if (opts.status === "PAIRED" || opts.status === "IN_PROGRESS")
    classes.push("paired");
  return classes.join(" ");
}

interface RoundChipsProps {
  total: number;
  /** 1-indexed round that's fully complete and earlier; clicking opens it. */
  played: number;
  /** 1-indexed round currently being viewed/played; pulses for live. */
  current?: number;
  /** href builder; if absent the chips are non-interactive */
  hrefFor?: (round: number) => string;
  /**
   * Explicit round numbers instead of the `1..total` sequence — used by a
   * MULTI-STAGE pipeline, where a stage owns an arbitrary window of the
   * tournament-global numbering (rounds 5–7 of 7) and `1..total` would offer
   * links to rounds that belong to another stage.
   *
   * Omitted for every classic tournament, which keeps the original strip exactly.
   */
  numbers?: number[];
  /**
   * Which of `numbers` are COMPLETED. Only consulted together with `numbers`,
   * because the `played` count is meaningless for a non-contiguous window.
   */
  completed?: number[];
}

/**
 * The 7-square round progress strip from the design. `played` rounds get the
 * green "done" treatment, `current` pulses red, the rest are quiet outlines.
 */
export function RoundChips({
  total,
  played,
  current,
  hrefFor,
  numbers,
  completed,
}: RoundChipsProps) {
  const sequence = numbers ?? Array.from({ length: total }, (_, i) => i + 1);
  const doneSet = numbers ? new Set(completed ?? []) : null;
  return (
    <div className="bg-rounds">
      {sequence.map((round) => {
        const isDone = doneSet ? doneSet.has(round) : round <= played;
        const cls = isDone ? "r done" : round === current ? "r now" : "r";
        if (hrefFor) {
          return (
            <Link key={round} href={hrefFor(round)} className={cls}>
              {round}
            </Link>
          );
        }
        return (
          <span key={round} className={cls}>
            {round}
          </span>
        );
      })}
    </div>
  );
}
