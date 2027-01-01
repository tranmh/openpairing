"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { RoundSummary } from "./pairing-types";
import { roundSystemLabels } from "./round-logic";

const STATUS_COLORS: Record<string, string> = {
  PAIRED: "bg-blue-100 text-blue-800",
  IN_PROGRESS: "bg-yellow-100 text-yellow-800",
  COMPLETED: "bg-green-100 text-green-800",
};

/**
 * TeamPairingsView's round tabs: one per round, with its status, the system
 * that paired it (once rounds of several systems are listed — a tournament
 * converted mid-event) and its scheduled date. Renders nothing without rounds.
 */
export function TeamRoundTabs({
  rounds,
  selectedRound,
  selectRound,
  roundLabels,
  scheduleMap,
}: {
  rounds: RoundSummary[];
  selectedRound: number | null;
  selectRound: (roundNumber: number) => void;
  /** `roundNumber → label` of a multi-stage pipeline; undefined keeps `R{n}`. */
  roundLabels?: Record<number, string>;
  scheduleMap?: Record<number, string>;
}) {
  const tType = useTranslations("tournamentType");
  const format = useFormat();
  // Which system paired each round, once rounds of several systems are listed.
  const roundSystems = roundSystemLabels(rounds);

  if (rounds.length === 0) return null;
  return (
    <div className="flex gap-1 flex-wrap print:hidden">
      {rounds.map((r) => (
        <Button
          key={r.roundNumber}
          variant={selectedRound === r.roundNumber ? "default" : "outline"}
          aria-pressed={selectedRound === r.roundNumber}
          size="sm"
          onClick={() => selectRound(r.roundNumber)}
        >
          <span className="flex flex-col items-center">
            <span>
              {roundLabels ? (
                <>{roundLabels[r.roundNumber] ?? `R${r.roundNumber}`}</>
              ) : (
                <>R{r.roundNumber}</>
              )}
              <Badge
                variant="secondary"
                className={`ml-1 text-xs ${STATUS_COLORS[r.status] ?? ""}`}
              >
                {r.status === "COMPLETED"
                  ? "\u2713"
                  : r.status === "IN_PROGRESS"
                    ? "\u25CF"
                    : "\u25CB"}
              </Badge>
            </span>
            {roundSystems[r.roundNumber] && (
              <span className="text-[0.625rem] opacity-80" data-testid="round-pairing-system">
                {tType(roundSystems[r.roundNumber])}
              </span>
            )}
            {scheduleMap?.[r.roundNumber] && (
              <span className="text-[0.625rem] font-normal opacity-70">
                {format.instantDayMonth(scheduleMap[r.roundNumber])}
              </span>
            )}
          </span>
        </Button>
      ))}
    </div>
  );
}
