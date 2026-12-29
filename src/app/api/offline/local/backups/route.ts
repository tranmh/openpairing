import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { parseBody, route } from "@/lib/api/route";
import { requireLocalOwner } from "../_shared";

/**
 * The local backups of the binary (docs/plans/offline-single-binary.md,
 * Phase 5 A): GET the list, the pending restore and the disk use; POST
 * `{ backupId }` requests a restore — carried out by the launcher at the next
 * start, with the server stopped (src/lib/offline/backups/restore.ts);
 * DELETE cancels the request. Offline profile only, the local owner, the
 * browser session only (a credential-free token must not replace the data).
 */
const postSchema = z.object({ backupId: z.string().min(1).max(64) }).strict();

async function view() {
  return (await import("@/lib/offline/backups/view")).backupsView();
}

export const GET = route("GET /api/offline/local/backups", { ns: "common" }, async () => {
  await requireLocalOwner();
  return NextResponse.json({ backups: await view() }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = route("POST /api/offline/local/backups", { ns: "common" }, async (request) => {
  await requireLocalOwner();
  const body = await parseBody(request, postSchema, { ns: "common", key: "validationFailed" });
  const current = await view();
  if (!current.backups.some((b) => b.id === body.backupId)) {
    const t = await getTranslations("offlineBackups");
    return NextResponse.json({ error: t("errors.notFound"), code: "BACKUP_NOT_FOUND" }, { status: 404 });
  }
  const { offlineDataLayout } = await import("@/lib/offline/paths");
  await (await import("@/lib/offline/backups/restore")).requestRestore(offlineDataLayout().root, body.backupId);
  return NextResponse.json({ backups: await view() });
});

export const DELETE = route("DELETE /api/offline/local/backups", { ns: "common" }, async () => {
  await requireLocalOwner();
  const { offlineDataLayout } = await import("@/lib/offline/paths");
  await (await import("@/lib/offline/backups/restore")).cancelRestoreRequest(offlineDataLayout().root);
  return NextResponse.json({ backups: await view() });
});
