"use client";

import { useTranslations } from "next-intl";

type Override = {
  criterion?: string;
  fideRatingType?: string;
  fideRelevant?: boolean;
  violations?: {
    players?: true;
    teamOrder?: true;
    boardOrder?: { teamId: string; teamName: string }[];
  };
};

/**
 * Plain-language line for a ROUND_GENERATED entry that carries
 * `meta.startingOrderOverride` — round 1 was generated with "Continue anyway"
 * over a starting order that failed the pre-R1 sort check
 * (docs/plans/pre-r1-sort-transparency.md). Arbiter dashboard only; the
 * public feed strips the field.
 */
export function AuditStartingOrderNote({
  meta,
}: {
  meta: Record<string, unknown> | undefined;
}) {
  const t = useTranslations("audit");
  const tSort = useTranslations("sortingDisplay");

  const override = meta?.startingOrderOverride as Override | undefined;
  if (!override) return null;

  const violations = override.violations ?? {};
  const criterion = override.criterion
    ? tSort(override.criterion, { fideType: override.fideRatingType ?? "FIDE_STANDARD" })
    : "";
  const orderViolated = violations.players === true || violations.teamOrder === true;
  const boardTeams = violations.boardOrder?.map((b) => b.teamName).join(", ");

  return (
    <span
      className="mt-0.5 block text-xs text-amber-800 dark:text-amber-300"
      data-testid="audit-starting-order-note"
    >
      {orderViolated
        ? override.fideRelevant
          ? t("startingOrderOverrideFide", { criterion })
          : t("startingOrderOverride", { criterion })
        : null}
      {orderViolated && boardTeams ? " " : null}
      {boardTeams ? t("startingOrderOverrideBoards", { teams: boardTeams }) : null}
    </span>
  );
}
