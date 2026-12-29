import { NextResponse } from "next/server";
import { z } from "zod";
import { parseBody, route } from "@/lib/api/route";
import { requireLocalOwner } from "../_shared";

/**
 * "Allow other devices on this network" (docs/plans/offline-single-binary.md,
 * Phase 4 A): GET the state (what runs now, the stored switches, this
 * machine's addresses with the link and its QR code); PUT
 * `{ allowOtherDevices?, arbiterSignIn?, preferredAddress? }`. The listening
 * switch applies at the next start (the launcher binds the socket); the
 * arbiter sign-in switch at once. Offline profile only, the local owner,
 * loopback only (the request guard).
 */
const putSchema = z
  .object({
    allowOtherDevices: z.boolean().optional(),
    arbiterSignIn: z.boolean().optional(),
    preferredAddress: z.union([z.ipv4(), z.null()]).optional(),
  })
  .strict();

export const GET = route("GET /api/offline/local/lan", { ns: "common" }, async () => {
  await requireLocalOwner();
  return NextResponse.json({ lan: await (await import("@/lib/offline/lan-view")).lanView() });
});

export const PUT = route("PUT /api/offline/local/lan", { ns: "common" }, async (request) => {
  await requireLocalOwner();
  const body = await parseBody(request, putSchema, { ns: "common", key: "validationFailed" });
  const { writeLanSettings } = await import("@/lib/offline/lan-settings");
  const { offlineDataLayout } = await import("@/lib/offline/paths");
  writeLanSettings(offlineDataLayout().root, body);
  return NextResponse.json({ lan: await (await import("@/lib/offline/lan-view")).lanView() });
});
