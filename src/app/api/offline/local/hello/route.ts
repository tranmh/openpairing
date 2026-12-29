import { NextResponse } from "next/server";
import { z } from "zod";
import { parseBody, route } from "@/lib/api/route";
import { requireLocalOwner } from "../_shared";

/**
 * The daily hello of this installation (docs/plans/offline-single-binary.md,
 * Phase 3c): GET the switch, the first-start notice and the update hint;
 * PUT `{ enabled?, disclosureSeen?, dismissedVersion? }` — the switch on the
 * Offline & Sync page, "got it" on the notice, "dismiss" on the hint (per
 * version). Switching on says hello at once (no waiting for the next daily
 * check; it still never blocks the answer: detached, with its time limit).
 * Offline profile only, the local owner.
 */
const putSchema = z
  .object({
    enabled: z.boolean().optional(),
    disclosureSeen: z.literal(true).optional(),
    dismissedVersion: z.string().max(64).optional(),
  })
  .strict();

export const GET = route("GET /api/offline/local/hello", { ns: "common" }, async () => {
  const { ctx } = await requireLocalOwner();
  const { readHelloState, helloView } = await import("@/lib/offline/hello");
  return NextResponse.json({ hello: helloView(await readHelloState(ctx.client)) });
});

export const PUT = route("PUT /api/offline/local/hello", { ns: "common" }, async (request) => {
  const { ctx } = await requireLocalOwner();
  const body = await parseBody(request, putSchema, { ns: "common", key: "validationFailed" });
  const { updateHelloState, helloView, helloIfDue } = await import("@/lib/offline/hello");
  const patch: Parameters<typeof updateHelloState>[1] = {};
  if (body.enabled !== undefined) patch.enabled = body.enabled;
  if (body.disclosureSeen) patch.disclosureSeen = true;
  if (body.dismissedVersion !== undefined) patch.dismissedVersion = body.dismissedVersion;
  // Switched (back) on: the next check may run now.
  if (body.enabled === true) patch.nextAttemptAt = null;
  const state = await updateHelloState(ctx.client, patch);
  if (body.enabled === true) {
    const { currentConnection } = await import("@/lib/offline/binary-sync");
    void helloIfDue({ client: ctx.client, connectedUrl: async () => (await currentConnection(ctx))?.baseUrl ?? null });
  }
  return NextResponse.json({ hello: helloView(state) });
});
