/**
 * Shared by the binary's local sync routes (docs/plans/offline-single-binary.md,
 * Phase 3b, B): `/api/offline/local/*` exist only in the offline profile
 * (an empty 404 elsewhere, before any guard), for the local owner
 * (`requireAdmin`), and answer a failed sync action as `{ error, code,
 * serverMessage }` — the text from `offlineBinary.errors.<code>`, the
 * server's own explanation beside it when it sent one; a refusal with a way
 * out (released, outdated app, busy, revision conflict) is the explained
 * 409 block with the same `error` / `code` (finding 73, ./sync-blocks.ts). Route-level code
 * (tracked by the `offline/seams` lint rule like src/lib/offline/).
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, exit } from "@/lib/api/route";
import { requireAdmin } from "@/lib/auth-helpers";
import { isOfflineProfile } from "@/lib/offline/profile";
import type { BinaryContext } from "@/lib/offline/binary-sync";

export async function requireLocalOwner(): Promise<{ ctx: BinaryContext; userId: string }> {
  if (!isOfflineProfile()) exit(new NextResponse(null, { status: 404 }));
  const { user } = authed(await requireAdmin());
  const { defaultBinaryContext } = await import("@/lib/offline/binary-sync");
  return { ctx: await defaultBinaryContext(user.id), userId: user.id };
}

/** A failed sync action as its answer (an unknown error is rethrown: `route()` answers it 500). */
export async function failureResponse(err: unknown): Promise<NextResponse> {
  const { explainSyncFailure } = await import("@/lib/offline/binary-sync");
  const { UnitBusyError } = await import("@/lib/offline/background-sync");
  const t = await getTranslations("offlineBinary");
  const { syncBlockInstance } = await import("@/lib/offline/sync-blocks");
  const { syncBlockResponse } = await import("@/lib/offline/sync-block-response");
  if (err instanceof UnitBusyError) {
    // Finding 73: a refusal with a way out is an explained block (BlockedActionDialog on the page).
    return syncBlockResponse(syncBlockInstance("UNIT_BUSY", t("errors.UNIT_BUSY"))!, "");
  }
  const ratingErr = err as { name?: string; code?: string; params?: Record<string, string | number> };
  if (ratingErr?.name === "RatingListImportError" && ratingErr.code) {
    return NextResponse.json({ error: translate(t, ratingErr.code, ratingErr.params ?? {}), code: ratingErr.code }, { status: 409 });
  }
  const f = explainSyncFailure(err);
  const instance = syncBlockInstance(f.code, translate(t, f.code, f.params), f.params, { serverMessage: f.serverMessage });
  if (instance) return syncBlockResponse(instance, "");
  return NextResponse.json({ error: translate(t, f.code, f.params), code: f.code, serverMessage: f.serverMessage }, { status: f.status });
}

function translate(t: Awaited<ReturnType<typeof getTranslations>>, code: string, params: Record<string, string | number>): string {
  const key = `errors.${code}`;
  return t.has(key) ? t(key, params) : t("errors.UNKNOWN", { code });
}
