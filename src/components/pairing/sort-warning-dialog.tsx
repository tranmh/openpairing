"use client";

import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DEFAULT_SORTING_DISPLAY } from "@/lib/player-sorting";
import { SORTING_DISPLAY_VALUES } from "@/lib/validations/tournament";

export type SortWarningViolations = {
  players?: true;
  teamOrder?: true;
  boardOrder?: { teamId: string; teamName: string }[];
};

/**
 * Client state for an open pre-R1 sort warning: the 409
 * PARTICIPANTS_NOT_SORTED payload plus the criterion the arbiter picked in the
 * "Sort by" select (preselected with the tournament's own).
 */
export type SortWarningState = {
  violations: SortWarningViolations;
  /** Tournament `sortingDisplay` the order was checked against. */
  criterion: string;
  fideRatingType: string;
  /** Swiss: an unsorted start is not FIDE-conform (C.04.2). */
  fideRelevant: boolean;
  /** FIDE mode ACTIVE: the server refuses "continue anyway" for a Swiss start. */
  fideModeActive: boolean;
  /** Criterion "Sort now and continue" sends. */
  selectedCriterion: string;
};

/** Build the dialog state from a 409 PARTICIPANTS_NOT_SORTED response body. */
export function sortWarningFromResponse(data: unknown): SortWarningState {
  const d = (data ?? {}) as Record<string, unknown>;
  const criterion =
    typeof d.criterion === "string" ? d.criterion : DEFAULT_SORTING_DISPLAY;
  return {
    violations: (d.violations ?? {}) as SortWarningViolations,
    criterion,
    fideRatingType:
      typeof d.fideRatingType === "string" ? d.fideRatingType : "FIDE_STANDARD",
    fideRelevant: d.fideRelevant === true,
    fideModeActive: d.fideModeActive === true,
    selectedCriterion: criterion,
  };
}

/**
 * Body for the "sort now" call: the chosen criterion is only sent when it
 * differs from the tournament's — the server then persists it as the
 * tournament's `sortingDisplay` (one criterion drives display, check and engine).
 */
export function sortCriterionOverride(
  warning: Pick<SortWarningState, "criterion" | "selectedCriterion">,
): { sortingDisplay?: string } {
  return warning.selectedCriterion !== warning.criterion
    ? { sortingDisplay: warning.selectedCriterion }
    : {};
}

export function SortWarningDialog({
  open,
  onOpenChange,
  warning,
  canChangeCriterion,
  onSelectedCriterionChange,
  onSortAndContinue,
  onContinueAnyway,
  working,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  warning: SortWarningState | null;
  /**
   * Config permission (OWNER/FULL): picking another criterion changes the
   * tournament setting, which the API refuses for OPERATIONS collaborators.
   * Without it the dialog still names the criterion and can sort by it.
   */
  canChangeCriterion: boolean;
  onSelectedCriterionChange: (criterion: string) => void;
  onSortAndContinue: () => void;
  onContinueAnyway: () => void;
  working: boolean;
}) {
  const t = useTranslations("pairing");
  const tc = useTranslations("common");
  const tSort = useTranslations("sortingDisplay");

  if (!warning) return null;
  const { violations } = warning;

  const label = (value: string) =>
    tSort(value, { fideType: warning.fideRatingType });
  const criterionLabel = label(warning.criterion);

  const hasAutoFixable = violations.players || violations.teamOrder;
  const boardTeams = violations.boardOrder
    ?.map((v) => v.teamName)
    .join(", ");
  // FIDE conformity is about the starting order itself; a board-order-only
  // finding (DSB rule) does not make a Swiss start non-conform.
  const notFideConform = warning.fideRelevant && !!hasAutoFixable;
  const continueBlocked = notFideConform && warning.fideModeActive;

  const items = Object.fromEntries(
    SORTING_DISPLAY_VALUES.map((v) => [
      v,
      v === warning.criterion
        ? t("sortByTournamentSetting", { criterion: label(v) })
        : label(v),
    ]),
  );

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("participantsNotSortedTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("participantsNotSortedDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="text-sm" data-testid="sort-warning-criterion">
          {t("sortCriterionChecked", { criterion: criterionLabel })}
        </p>
        <ul className="list-disc pl-5 space-y-1 text-sm">
          {violations.players && (
            <li>{t("playersNotSorted", { criterion: criterionLabel })}</li>
          )}
          {violations.teamOrder && (
            <li>{t("teamOrderNotSorted", { criterion: criterionLabel })}</li>
          )}
          {boardTeams && (
            <li>
              {t("boardOrderNotSorted", { teams: boardTeams })}
              <div className="text-xs text-muted-foreground mt-1">
                {t("boardOrderFixHint")}
              </div>
            </li>
          )}
        </ul>
        {hasAutoFixable && canChangeCriterion && (
          <div className="space-y-1">
            <label
              id="sort-warning-sort-by-label"
              className="text-sm font-medium"
            >
              {t("sortBy")}
            </label>
            <Select
              value={warning.selectedCriterion}
              onValueChange={(v) => {
                if (typeof v === "string") onSelectedCriterionChange(v);
              }}
              items={items}
              disabled={working}
            >
              <SelectTrigger
                aria-labelledby="sort-warning-sort-by-label"
                className="w-full"
                data-testid="sort-warning-sort-by"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORTING_DISPLAY_VALUES.map((v) => (
                  <SelectItem key={v} value={v}>
                    {items[v]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{t("sortByHint")}</p>
          </div>
        )}
        {notFideConform ? (
          <p
            role="alert"
            data-testid="sort-warning-fide-notice"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive"
          >
            {t("notFideConformNotice")}
            {continueBlocked && (
              <span className="mt-1 block font-normal">
                {t("fideModeBlocksContinue")}
              </span>
            )}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground" data-testid="sort-warning-note">
            {t("continueAnywayNote")}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={working}>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              onContinueAnyway();
            }}
            disabled={working || continueBlocked}
            className={
              notFideConform
                ? "bg-destructive/10 text-destructive hover:bg-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30"
                : "bg-amber-800 text-white hover:bg-amber-900"
            }
          >
            {t("continueAnyway")}
          </AlertDialogAction>
          {hasAutoFixable && (
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                onSortAndContinue();
              }}
              disabled={working}
            >
              {working ? t("sorting") : t("sortNowAndContinue")}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
