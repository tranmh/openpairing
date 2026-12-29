import {
  getDefaultColumns,
  isCustomizable,
  type LayoutColumn,
  type CustomizableReportType,
} from "./column-defaults";

export interface ReportLayoutConfig {
  id: string;
  name: string;
  reportType: string;
  isDefault: boolean;
  columns: LayoutColumn[];
  fontSize: number;
  fontFamily: string;
  linesPerPage: number;
}

export function getVisibleColumns(
  layout: LayoutColumn[] | null,
  reportType: string,
): LayoutColumn[] {
  if (!layout && isCustomizable(reportType)) {
    return getDefaultColumns(reportType).filter((c) => c.visible);
  }
  if (!layout) return [];
  return layout.filter((c) => c.visible);
}

/**
 * The visible columns of a start list (starting-rank / alphabetical). A saved
 * layout decides; without one, the defaults plus the optional columns the
 * data calls for (`playerListOptionalColumns`, the rule the Excel export
 * shares).
 */
export function getPlayerListVisibleColumns(
  layout: LayoutColumn[] | null,
  reportType: "starting-rank" | "alphabetical",
  optional: { ageClass: boolean; publicRemark: boolean } | undefined,
): LayoutColumn[] {
  if (layout) return getVisibleColumns(layout, reportType);
  return getDefaultColumns(reportType).filter(
    (c) =>
      c.visible ||
      (c.key === "ageClass" && !!optional?.ageClass) ||
      (c.key === "publicRemark" && !!optional?.publicRemark),
  );
}

export function getAllColumns(
  layout: LayoutColumn[] | null,
  reportType: string,
): LayoutColumn[] {
  if (!isCustomizable(reportType)) return [];
  const defaults = getDefaultColumns(reportType as CustomizableReportType);
  if (!layout) return defaults;

  const result = layout.map((c) => ({ ...c }));
  const existingKeys = new Set(result.map((c) => c.key));
  for (const def of defaults) {
    if (!existingKeys.has(def.key)) {
      result.push({ ...def, visible: false });
    }
  }
  return result;
}

export function parseLayoutColumns(columnsJson: unknown): LayoutColumn[] {
  if (!Array.isArray(columnsJson)) return [];
  // A stored entry that is not an object (null, a string) is skipped: a
  // damaged saved layout must not take the report page down.
  return columnsJson
    .filter((c): c is Record<string, unknown> => typeof c === "object" && c !== null)
    .map((c) => ({
    key: String(c.key ?? ""),
    label: String(c.label ?? ""),
    visible: Boolean(c.visible),
  }));
}
