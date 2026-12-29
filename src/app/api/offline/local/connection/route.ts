import { NextResponse } from "next/server";
import { z } from "zod";
import { parseBody, route } from "@/lib/api/route";
import { failureResponse, requireLocalOwner } from "../_shared";

/**
 * The binary's connection to openpairing.org (docs/plans/offline-single-
 * binary.md, Phase 3b, A.3). GET: the stored connection (never the token);
 * `?check=1` also asks the server (who, sync on, version, release). PUT
 * `{ baseUrl, token }`: verify and store (token encrypted). DELETE:
 * disconnect (the stored token is deleted). Offline profile, local owner.
 */
const connectSchema = z.object({ baseUrl: z.string().trim().min(1).max(500), token: z.string().trim().min(1).max(300) });

export const GET = route("GET /api/offline/local/connection", { ns: "common" }, async (request) => {
  const { ctx } = await requireLocalOwner();
  const { currentConnection, connectedClient } = await import("@/lib/offline/binary-sync");
  const { versionRefusal } = await import("@/lib/offline/push-plan");
  const { readSyncVersion } = await import("@/lib/offline/sync-payload");
  const connection = await currentConnection(ctx);
  if (!connection || new URL(request.url).searchParams.get("check") !== "1") return NextResponse.json({ connection, server: null });
  try {
    const server = await (await connectedClient(ctx)).serverInfo();
    const skew = versionRefusal(await readSyncVersion(ctx.client), server.serverVersion);
    return NextResponse.json({ connection, server, versionCode: skew?.code ?? null, appVersion: ctx.info.appVersion });
  } catch (err) {
    return failureResponse(err);
  }
});

export const PUT = route("PUT /api/offline/local/connection", { ns: "common" }, async (request) => {
  const { ctx } = await requireLocalOwner();
  const body = await parseBody(request, connectSchema, { ns: "common", key: "validationFailed" });
  const { connect } = await import("@/lib/offline/binary-sync");
  try {
    const result = await connect(ctx, body);
    return NextResponse.json({ ...result, appVersion: ctx.info.appVersion });
  } catch (err) {
    return failureResponse(err);
  }
});

export const DELETE = route("DELETE /api/offline/local/connection", { ns: "common" }, async () => {
  const { ctx } = await requireLocalOwner();
  const { disconnect } = await import("@/lib/offline/binary-sync");
  await disconnect(ctx);
  return NextResponse.json({ connection: null });
});
