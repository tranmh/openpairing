// Pure decisions of the bulk output dialog (bulk-output-dialog.tsx): which
// report types it lists per output mode, and the request it builds from the
// selection.
import { REPORT_TYPES, type ReportType } from "@/lib/reports/format";
import {
  isReportAvailable,
  type ReportAvailabilityInput,
} from "@/lib/reports/availability";
import { isExcelReportBuildable } from "@/lib/reports/excel-support";

export type OutputMode = "print" | "excel";

type ReportTypeDef = (typeof REPORT_TYPES)[number];

/**
 * The checklist, in `REPORT_TYPES` order. Print: what the reports page offers
 * (`isReportAvailable`, the toolbar's rule). Excel: only what the Excel
 * export builds for the tournament (`isExcelReportBuildable`), so the dialog
 * never sends an entry the route refuses.
 */
export function bulkDialogReportTypes(
  mode: OutputMode,
  input: ReportAvailabilityInput,
): ReportTypeDef[] {
  const offered = mode === "excel" ? isExcelReportBuildable : isReportAvailable;
  return REPORT_TYPES.filter((rt) => offered(rt.key, input));
}

/**
 * The selected entries the current checklist lists, in selection order. A
 * selection made in print mode stays in state (switching back restores it)
 * but is neither counted nor sent while its type is not listed.
 */
function listedSelection(
  selected: ReadonlyMap<ReportType, readonly number[]>,
  offered: readonly ReportTypeDef[],
): [ReportTypeDef, readonly number[]][] {
  const out: [ReportTypeDef, readonly number[]][] = [];
  for (const [key, rounds] of selected) {
    const def = offered.find((rt) => rt.key === key);
    if (def) out.push([def, rounds]);
  }
  return out;
}

/** Reports to generate: each round counts as one for a round-specific type. */
export function bulkReportCount(
  selected: ReadonlyMap<ReportType, readonly number[]>,
  offered: readonly ReportTypeDef[],
): number {
  return listedSelection(selected, offered).reduce(
    (count, [def, rounds]) => count + (def.roundSpecific ? rounds.length : 1),
    0,
  );
}

/** The `reports` parameter: `type:round` per round of a round-specific type, else `type`. */
export function bulkReportsParam(
  selected: ReadonlyMap<ReportType, readonly number[]>,
  offered: readonly ReportTypeDef[],
): string {
  return listedSelection(selected, offered)
    .flatMap(([def, rounds]) =>
      def.roundSpecific ? rounds.map((round) => `${def.key}:${round}`) : [def.key],
    )
    .join(",");
}
