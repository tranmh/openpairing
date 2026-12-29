import { NextResponse } from "next/server";
import { z } from "zod";
import { parseBody, route } from "@/lib/api/route";
import { failureResponse, requireLocalOwner } from "../_shared";

/**
 * "On this computer" (docs/plans/offline-single-binary.md, Phase 3b, B).
 * GET: every local event and tournament with its sync state and the actions
 * it allows. POST `{ action, kind, id }`: one sync action — takeOffline /
 * downloadAgain (a remote id), push / checkin / retryPush, upload /
 * uploadAsNew, fetchStatus, forget. One action at a time per tournament or
 * event: an action waits up to a minute for one under way (the background push after a completed round), then 409 UNIT_BUSY. A refusal answers `{ error, code, serverMessage }`.
 */
const actionSchema = z.object({
  action: z.enum(["takeOffline", "downloadAgain", "push", "checkin", "retryPush", "upload", "uploadAsNew", "fetchStatus", "forget"]),
  kind: z.enum(["tournament", "event"]),
  id: z.string().regex(/^[a-z0-9]{20,40}$/),
});

/** How long an action waits for the unit's running exchange (a background push) before 409 UNIT_BUSY. */
const MANUAL_WAIT_MS = 60_000;

export const GET = route("GET /api/offline/local/sync", { ns: "common" }, async () => {
  const { ctx } = await requireLocalOwner();
  const { listLocalSync, currentConnection } = await import("@/lib/offline/binary-sync");
  return NextResponse.json({ connection: await currentConnection(ctx), entries: await listLocalSync(ctx) });
});

export const POST = route("POST /api/offline/local/sync", { ns: "common" }, async (request) => {
  const { ctx } = await requireLocalOwner();
  const body = await parseBody(request, actionSchema, { ns: "common", key: "validationFailed" });
  const sync = await import("@/lib/offline/binary-sync");
  const { withUnitLock } = await import("@/lib/offline/background-sync");
  try {
    const result = await withUnitLock(body.kind, body.id, async () => {
      switch (body.action) {
        case "takeOffline":
          return sync.takeOffline(ctx, body.kind, body.id);
        case "downloadAgain":
          return sync.downloadAgain(ctx, body.kind, body.id);
        case "push":
        case "retryPush":
        case "checkin": {
          const opts = { checkin: body.action === "checkin" };
          return body.kind === "event" ? sync.pushEvent(ctx, body.id, opts) : sync.pushTournament(ctx, body.id, opts);
        }
        case "upload":
        case "uploadAsNew":
          return sync.uploadTournament(ctx, body.id);
        case "fetchStatus":
          return sync.refreshStatus(ctx, body.kind, body.id);
        case "forget":
          await sync.forgetRemote(ctx, body.kind, body.id);
          return { forgotten: true };
      }
    }, { waitMs: MANUAL_WAIT_MS });
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return failureResponse(err);
  }
});
