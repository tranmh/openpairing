/** The rating files per format (`GET …/export/formats`): what they hold, and their addresses. */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
// Type-only: the builder itself stays out of the client bundle.
import type { FormatFile } from "@/lib/export/format-files";

export interface FormatExportCheck {
  /** Games played after their match was won. */
  afterDecision: number;
  files: Omit<FormatFile, "content">[];
}

export function formatExportUrl(tournamentId: string, format: FormatFile["format"] | "ALL", afterDecision: boolean): string {
  return `/api/tournaments/${tournamentId}/export/formats?format=${format}${afterDecision ? "&afterDecision=1" : ""}`;
}

export function checkFormatExport(tournamentId: string, afterDecision: boolean, fetchImpl?: ApiFetchOptions["fetchImpl"]): Promise<ApiResult<FormatExportCheck>> {
  return apiFetch<FormatExportCheck>(`${formatExportUrl(tournamentId, "ALL", afterDecision)}&check=1`, { fetchImpl });
}
