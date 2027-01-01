import { NextResponse } from "next/server";
import { parseBody, route } from "@/lib/api/route";
import { nearestSchema } from "@/lib/geo/nearby";
import { nearestPostalCode } from "@/lib/geo/postal-codes";

/**
 * The postal code nearest to the visitor's position. The position comes in
 * the body, so no address and no access log holds it, and nothing stores it.
 */
export const POST = route("POST /api/public/geo/nearest", { ns: "common", validation: { ns: "apiError", key: "invalidRequest", details: false } }, async (request) => {
  const at = await parseBody(request, nearestSchema, { ns: "apiError", key: "invalidRequest", details: false });
  return NextResponse.json({ plz: nearestPostalCode(at)?.code ?? null }, { headers: { "Cache-Control": "no-store" } });
});
