import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { route } from "@/lib/api/route";
import { isOfflineProfile } from "@/lib/offline/profile";

/**
 * The explained refusal of a write while the disk is almost full
 * (docs/plans/offline-single-binary.md, Phase 5 C; src/lib/offline/disk-guard.ts):
 * 507 `{ error, code: "DISK_ALMOST_FULL", freeMb }` in the request's language.
 * Reached through the proxy's rewrite, with the refused request's method.
 * Outside the offline profile the route does not exist (404, empty body).
 */
async function refuse(): Promise<Response> {
  if (!isOfflineProfile()) return new NextResponse(null, { status: 404 });
  const { freeBytes } = await import("@/lib/offline/disk-guard");
  const { offlineDataLayout } = await import("@/lib/offline/paths");
  const layout = offlineDataLayout();
  const free = freeBytes(layout.root);
  const freeMb = free === null ? null : Math.floor(free / 1_048_576);
  const t = await getTranslations("offlineProfile");
  return NextResponse.json({ error: t("diskAlmostFull", { free: freeMb ?? 0, dir: layout.backups }), code: "DISK_ALMOST_FULL", freeMb }, { status: 507 });
}

export const GET = route("GET /api/offline/disk-full", { ns: "common" }, refuse);
export const POST = route("POST /api/offline/disk-full", { ns: "common" }, refuse);
export const PUT = route("PUT /api/offline/disk-full", { ns: "common" }, refuse);
export const PATCH = route("PATCH /api/offline/disk-full", { ns: "common" }, refuse);
export const DELETE = route("DELETE /api/offline/disk-full", { ns: "common" }, refuse);
