/**
 * `POST /api/tournaments/swt-import` of the "Import SWT" dialog
 * (swt-import-dialog.tsx): a SwissChess `.SWT` file as multipart form data.
 * The file goes as the `File` itself — it is binary and must never be read as
 * text. Pinned by __tests__/swt-import-api.test.ts; `fetchImpl` is the test
 * seam (src/components/CLAUDE.md, "Client data access").
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import { isSwissSystem } from "@/lib/tournament-types";

/** One import warning of the route (`{ code, message }`). */
export interface SwtImportWarning {
  code: string;
  message: string;
}

export interface SwtImportOptions {
  file: File;
  ratedFide: boolean;
  ratedNational: boolean;
  /**
   * Empty: the type the file declares (Swiss, or round robin for a WAM group /
   * round-robin file). The dialog chooses a pairing system; for a team file
   * it is sent as the team type (`teamTypeOverride`).
   */
  typeOverride: "" | "SWISS" | "ROUND_ROBIN";
}

/** The header's team count (u16 LE @1332, `OFF.teams` in src/lib/parsers/swt/decode.ts; 0 in individual files). */
export const SWT_TEAM_COUNT_OFFSET = 1332;

/**
 * Whether a `.SWT` file is a team tournament: reads the two header bytes
 * of the team count (binary, never as text). A file too short to have them is
 * treated as individual — the import refuses it with its own explanation.
 */
export async function swtFileIsTeam(file: Blob): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(SWT_TEAM_COUNT_OFFSET, SWT_TEAM_COUNT_OFFSET + 2).arrayBuffer());
  return bytes.length === 2 && (bytes[0] | (bytes[1] << 8)) > 0;
}

/**
 * The `typeOverride` the route gets. The route refuses an override across
 * the individual / team line (TYPE_OVERRIDE_MISMATCH), so the dialog's
 * "Swiss" / "Round robin" become SWISS_TEAM / RR_TEAM for a team file.
 */
export function teamTypeOverride(
  typeOverride: SwtImportOptions["typeOverride"],
  teamFile: boolean,
): "" | "SWISS" | "ROUND_ROBIN" | "SWISS_TEAM" | "RR_TEAM" {
  if (!typeOverride || !teamFile) return typeOverride;
  return isSwissSystem(typeOverride) ? "SWISS_TEAM" : "RR_TEAM";
}

/** The multipart body of the import: the file plus the route's option fields. */
export function buildSwtImportForm(options: SwtImportOptions, teamFile = false): FormData {
  const fd = new FormData();
  fd.set("file", options.file);
  fd.set("ratedFide", options.ratedFide ? "true" : "false");
  fd.set("ratedNational", options.ratedNational ? "true" : "false");
  const typeOverride = teamTypeOverride(options.typeOverride, teamFile);
  if (typeOverride) fd.set("typeOverride", typeOverride);
  return fd;
}

/** Import a `.SWT` file as a new tournament; answers its id, public slug and the import warnings. */
export async function importSwtFile(
  options: SwtImportOptions,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<{ id: string; publicSlug?: string | null; warnings?: SwtImportWarning[] }>> {
  // The header is only read when an override has to be mapped.
  const teamFile = options.typeOverride ? await swtFileIsTeam(options.file) : false;
  return apiFetch<{ id: string; publicSlug?: string | null; warnings?: SwtImportWarning[] }>(
    "/api/tournaments/swt-import",
    {
      method: "POST",
      rawBody: buildSwtImportForm(options, teamFile),
      errorBody: "lenient",
      fetchImpl,
    },
  );
}
