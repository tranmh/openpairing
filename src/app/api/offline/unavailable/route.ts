import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { isOfflineProfile } from "@/lib/offline/profile";
import { offlineRefusalResponse } from "../_refusal";

/**
 * The explained refusal of a feature the offline profile switches off
 * (docs/plans/offline-single-binary.md, Phase 1): 409
 * `{ error, code: "OFFLINE_UNAVAILABLE", feature }`. Reached through the
 * proxy's rewrite (src/lib/offline/unavailable-routes.ts), with the method of
 * the refused request. Outside the offline profile the route does not exist
 * (404, empty body).
 */
async function refuse(request: Request): Promise<Response> {
  if (!isOfflineProfile()) return new NextResponse(null, { status: 404 });
  return offlineRefusalResponse(new URL(request.url).searchParams.get("feature"));
}

export const GET = route("GET /api/offline/unavailable", { ns: "common" }, refuse);
export const POST = route("POST /api/offline/unavailable", { ns: "common" }, refuse);
export const PUT = route("PUT /api/offline/unavailable", { ns: "common" }, refuse);
export const PATCH = route("PATCH /api/offline/unavailable", { ns: "common" }, refuse);
export const DELETE = route("DELETE /api/offline/unavailable", { ns: "common" }, refuse);
