/**
 * `POST /api/tournaments/[id]/swt-import` of the "Update from SWT" dialog
 * (swt-overwrite-dialog.tsx): the file as multipart (binary, never read as
 * text), `?preview=1` for the change report, `?ack=` for the confirmations
 * accepted. Pinned by __tests__/swt-overwrite-api.test.ts; `fetchImpl` is
 * the test seam (src/components/CLAUDE.md, "Client data access").
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockPayload } from "@/lib/blocks/response";
import type { OverwriteReport } from "@/lib/ingest/overwrite-plan";

export interface SwtOverwriteWarning {
  code: string;
  message: string;
}

export interface SwtOverwritePreview {
  preview: true;
  unchanged: boolean;
  report: OverwriteReport;
  confirmations: BlockPayload[];
  warnings: SwtOverwriteWarning[];
}

export interface SwtOverwriteDone {
  id: string;
  unchanged: boolean;
  report: OverwriteReport;
  warnings: SwtOverwriteWarning[];
  backupId?: string;
  status?: string;
}

function form(file: File): FormData {
  const fd = new FormData();
  fd.set("file", file);
  return fd;
}

export function swtOverwriteUrl(tournamentId: string, opts: { preview?: boolean; acks?: readonly string[] } = {}): string {
  const q = new URLSearchParams();
  if (opts.preview) q.set("preview", "1");
  if (opts.acks && opts.acks.length > 0) q.set("ack", opts.acks.join(","));
  const query = q.toString();
  return `/api/tournaments/${encodeURIComponent(tournamentId)}/swt-import${query ? `?${query}` : ""}`;
}

/** The change report: nothing is written. */
export function previewSwtOverwrite(
  tournamentId: string,
  file: File,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<SwtOverwritePreview>> {
  return apiFetch<SwtOverwritePreview>(swtOverwriteUrl(tournamentId, { preview: true }), {
    method: "POST",
    rawBody: form(file),
    errorBody: "lenient",
    fetchImpl,
  });
}

/** The update, with the confirmations accepted. */
export function applySwtOverwrite(
  tournamentId: string,
  file: File,
  acks: readonly string[],
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<SwtOverwriteDone>> {
  return apiFetch<SwtOverwriteDone>(swtOverwriteUrl(tournamentId, { acks }), {
    method: "POST",
    rawBody: form(file),
    errorBody: "lenient",
    fetchImpl,
  });
}
