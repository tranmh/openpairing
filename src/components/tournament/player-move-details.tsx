"use client";

import { useTranslations } from "next-intl";
import { LateEntrySection } from "./late-entry-section";
import type { LateEntryInfo, LateEntryResult, MissedRoundsSelection } from "./late-entry-logic";

/**
 * What moving into the chosen target means, shown in PlayerMoveDialog before
 * the arbiter confirms: nothing before the target's start; afterwards a line
 * that the players join it as late entrants, then the target's late entry —
 * a missed-rounds choice (Swiss) or why they are not paired (round robin,
 * WAM, knockout), with its ways out.
 */
export function MoveTargetDetails({
  targetName,
  started,
  info,
  selection,
  onChoose,
}: {
  targetName: string;
  started: boolean;
  info: LateEntryInfo | null;
  selection: MissedRoundsSelection;
  onChoose: (roundNumber: number, result: LateEntryResult) => void;
}) {
  const t = useTranslations("player");
  if (!started) return null;
  return (
    <div className="space-y-3">
      <p className="rounded-md bg-muted px-3 py-2 text-xs text-foreground" data-testid="move-dest-started">
        {t("moveDestStartedHint", { tournament: targetName })}
      </p>
      <LateEntrySection info={info} selection={selection} onChoose={onChoose} idPrefix="move" />
    </div>
  );
}
