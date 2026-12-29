import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";
import { requireAdmin } from "@/lib/auth-helpers";
import { isOfflineProfile } from "@/lib/offline/profile";

/**
 * Demo data of the offline binary (docs/plans/offline-single-binary.md,
 * Phase 2c): GET the state and progress, POST to load the seed's DEMO
 * tournaments, DELETE to remove exactly what was loaded. Loading and removing
 * run in the background; the page polls GET.
 *
 * Offline profile only: outside it the route does not exist (404, empty
 * body, before any auth). The local owner (ADMIN) only — `requireAdmin`.
 *
 * Refusals (409 `{ error, code }`): DEMO_DATA_EXISTS (load while demo data
 * — loaded, failed or incomplete — exists), DEMO_DATA_BUSY (a load or
 * removal runs), DEMO_DATA_NONE (nothing to remove), DEMO_DATA_CHANGED
 * (removal of tournaments the user changed since the load; `tournaments`
 * names them, `?confirm=changed` removes them too).
 */

const notHere = () => new NextResponse(null, { status: 404 });

async function service() {
  return import("@/lib/offline/demo-data/service");
}

async function refusal(code: "DEMO_DATA_EXISTS" | "DEMO_DATA_BUSY" | "DEMO_DATA_NONE", extra: object = {}) {
  const t = await getTranslations("offlineDemoData");
  const key = code === "DEMO_DATA_EXISTS" ? "errorExists" : code === "DEMO_DATA_BUSY" ? "errorBusy" : "errorNone";
  return NextResponse.json({ error: t(key), code, ...extra }, { status: 409 });
}

export const GET = route("GET /api/offline/demo-data", { ns: "common" }, async () => {
  if (!isOfflineProfile()) return notHere();
  authed(await requireAdmin());
  const { demoDataStatus } = await service();
  return NextResponse.json(await demoDataStatus());
});

export const POST = route("POST /api/offline/demo-data", { ns: "common" }, async () => {
  if (!isOfflineProfile()) return notHere();
  const { user } = authed(await requireAdmin());
  const { startDemoDataLoad, demoDataStatus } = await service();
  const outcome = await startDemoDataLoad(user.id);
  if (!outcome.started) return refusal(outcome.reason === "busy" ? "DEMO_DATA_BUSY" : "DEMO_DATA_EXISTS");
  return NextResponse.json(await demoDataStatus(), { status: 202 });
});

export const DELETE = route("DELETE /api/offline/demo-data", { ns: "common" }, async (request) => {
  if (!isOfflineProfile()) return notHere();
  authed(await requireAdmin());
  const confirmChanged = new URL(request.url).searchParams.get("confirm") === "changed";
  const { startDemoDataRemoval, demoDataStatus } = await service();
  const outcome = await startDemoDataRemoval({ confirmChanged });
  if (!outcome.started) {
    if (outcome.reason === "changed") {
      const t = await getTranslations("offlineDemoData");
      return NextResponse.json(
        { error: t("errorChanged"), code: "DEMO_DATA_CHANGED", tournaments: outcome.tournaments },
        { status: 409 },
      );
    }
    return refusal(outcome.reason === "busy" ? "DEMO_DATA_BUSY" : "DEMO_DATA_NONE");
  }
  return NextResponse.json(await demoDataStatus(), { status: 202 });
});
