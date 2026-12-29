import type { ReactNode } from "react";
import { REPORT_TYPES } from "@/lib/reports/format";
import type { ReportViewContext, ReportViewTarget } from "./context";
import type { ReportViewDef } from "./registry";

/**
 * What bulk print puts into one entry's page-break wrapper.
 *
 * - no view (unknown type) or a `singleOnly` view: nothing;
 * - a round-specific type (`REPORT_TYPES[].roundSpecific`): the view only when
 *   the entry carries a round (`type:round`). The check is `round && render()`,
 *   so a round of 0 or NaN is itself the result and prints as "0" / "NaN";
 * - every other type: the view.
 */
export function renderBulkEntry(
  type: string,
  view: Pick<ReportViewDef, "render" | "singleOnly"> | undefined,
  ctx: ReportViewContext,
  target: ReportViewTarget,
): ReactNode {
  const roundSpecific = REPORT_TYPES.find((r) => r.key === type)?.roundSpecific;
  return (
    view &&
    !view.singleOnly &&
    (roundSpecific ? target.round && view.render(ctx, target) : view.render(ctx, target))
  );
}
