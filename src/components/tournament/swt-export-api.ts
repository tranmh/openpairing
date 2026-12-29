/**
 * "Export SWT" asks first (docs/plans/swt-team-and-export.md, Phase 5):
 * `GET …/export/swt?check=1` answers the notes of the file(s) the download
 * would build (texts cut or changed, data the format cannot hold, inferred
 * encodings), so the overview shows them before the download. Pinned by
 * __tests__/swt-export-api.test.ts.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
// Type-only: the builder itself stays out of the client bundle.
import type { SwtExportNote } from "@/lib/export/swt-export";

/** One file of the check answer (a WAM without `group`: one per group). */
export interface SwtExportCheckFile {
  fileName: string;
  group?: string;
  notes: SwtExportNote[];
}

export interface SwtExportCheck {
  files: SwtExportCheckFile[];
}

export interface SwtExportTarget {
  tournamentId: string;
  /** A stage of a pipeline (required there, as for TRF). */
  stageId?: string;
  /** One WAM group's file instead of the zip of all groups. */
  group?: string;
}

/** The download URL (`.swt`, or `.zip` for all groups of a WAM). */
export function swtExportUrl({ tournamentId, stageId, group }: SwtExportTarget): string {
  const params = new URLSearchParams();
  if (stageId) params.set("stageId", stageId);
  if (group) params.set("group", group);
  const query = params.toString();
  return `/api/tournaments/${tournamentId}/export/swt${query ? `?${query}` : ""}`;
}

/** The check URL: the download URL plus `check=1`. */
export function swtExportCheckUrl(target: SwtExportTarget): string {
  const href = swtExportUrl(target);
  return `${href}${href.includes("?") ? "&" : "?"}check=1`;
}

type FetchImpl = NonNullable<ApiFetchOptions["fetchImpl"]>;

/** Longest plain-text error passed on (a proxy's HTML page must not fill a toast). */
const MAX_TEXT_ERROR = 500;

/**
 * The export route answers its refusals (knockout type, stage errors, unknown
 * group) as a plain-text 400, like the TRF route; `apiFetch` reads only JSON
 * error bodies. This seam turns a non-JSON error body into `{ error: text }`
 * so the button can show the server's message.
 */
export function withTextErrors(fetch: FetchImpl = globalThis.fetch): FetchImpl {
  return async (input, init) => {
    const res = await fetch(input, init);
    if (res.ok || (res.headers.get("content-type") ?? "").includes("json")) return res;
    const text = (await res.text().catch(() => "")).trim().slice(0, MAX_TEXT_ERROR);
    return new Response(JSON.stringify(text ? { error: text } : {}), {
      status: res.status,
      headers: { "Content-Type": "application/json" },
    });
  };
}

export function checkSwtExport(
  target: SwtExportTarget,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<SwtExportCheck>> {
  return apiFetch<SwtExportCheck>(swtExportCheckUrl(target), {
    headers: { Accept: "application/json" },
    fetchImpl: withTextErrors(fetchImpl),
  });
}
