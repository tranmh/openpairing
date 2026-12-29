import { NextResponse } from "next/server";
import { z } from "zod";
import { parseBody, route } from "@/lib/api/route";
import { failureResponse, requireLocalOwner } from "../_shared";
import { RATING_LIST_ID } from "@/lib/offline/rating-list-transfer";

/**
 * Rating lists from openpairing.org on this computer (docs/plans/offline-
 * single-binary.md, Phase 3b, D). GET: the server's lists (when connected)
 * beside the downloaded ones, each with its update state, and the download
 * job's progress. POST `{ remoteId }`: download (or update) in the
 * background — one at a time (409 DOWNLOAD_RUNNING). DELETE `?remoteId=`:
 * remove a downloaded list.
 *
 * Finding 79: GET reads the job BEFORE the records (a copy: the job object
 * changes in place). Read the other way round, a download finishing between
 * the two reads answered "done" without the new list, and the card, which
 * stops polling on "done", never showed it. Now a "done" job always comes
 * with the swapped-in list. An interrupted download (`INTERRUPTED`) keeps its
 * staging rows; POST `{ remoteId, resume: true }` continues it.
 *
 * Only an arbiter account may download (docs/plans/offline-arbiter-
 * activity.md): a connection whose stored account is no arbiter is answered
 * ARBITER_ACCOUNT_REQUIRED without asking the server (GET: as `remoteError`);
 * the server's own 403 with that code is explained the same way.
 */
const startSchema = z.object({ remoteId: z.string().regex(RATING_LIST_ID), resume: z.boolean().optional() });

export const GET = route("GET /api/offline/local/rating-lists", { ns: "common" }, async () => {
  const { ctx } = await requireLocalOwner();
  const { readListRecords, listUpdateState, arbiterAccountRefusal } = await import("@/lib/offline/binary-rating-lists");
  const { ratingJob } = await import("@/lib/offline/background-sync");
  const { connectedClient, currentConnection } = await import("@/lib/offline/binary-sync");
  const current = ratingJob();
  const job = current ? { ...current, error: current.error ? { ...current.error } : null } : null;
  const records = await readListRecords(ctx.client);
  let remote: Awaited<ReturnType<Awaited<ReturnType<typeof connectedClient>>["ratingLists"]>>["lists"] = [];
  let remoteError: unknown = null;
  const connection = await currentConnection(ctx);
  if (connection) {
    try {
      const refused = arbiterAccountRefusal(connection.account);
      if (refused) throw refused;
      remote = (await (await connectedClient(ctx)).ratingLists()).lists;
    } catch (err) {
      remoteError = err;
    }
  }
  const error = remoteError ? await (await failureResponse(remoteError)).json() : null;
  return NextResponse.json({
    remote: remote.map((l) => ({ ...l, update: listUpdateState(l, records) })),
    local: Object.values(records)
      .filter((r) => r.localId)
      .map(({ resume: _resume, ...r }) => r),
    job,
    remoteError: error,
  });
});

export const POST = route("POST /api/offline/local/rating-lists", { ns: "common" }, async (request) => {
  const { ctx } = await requireLocalOwner();
  const body = await parseBody(request, startSchema, { ns: "common", key: "validationFailed" });
  const { connectedClient, currentConnection } = await import("@/lib/offline/binary-sync");
  const { importRemoteRatingList, arbiterAccountRefusal } = await import("@/lib/offline/binary-rating-lists");
  const { startRatingJob, ratingJob } = await import("@/lib/offline/background-sync");
  try {
    const refused = arbiterAccountRefusal((await currentConnection(ctx))?.account);
    if (refused) return failureResponse(refused);
    const sync = await connectedClient(ctx);
    const list = (await sync.ratingLists()).lists.find((l) => l.id === body.remoteId);
    if (!list) return failureResponse(Object.assign(new Error("gone"), { name: "RatingListImportError", code: "LIST_CHANGED" }));
    const started = startRatingJob(list.id, list.entryCount, async (onProgress) => {
      await importRemoteRatingList({ client: ctx.client, sync, onProgress: (p) => onProgress(p.received) }, list, { resume: body.resume === true });
    });
    if (!started) return failureResponse(Object.assign(new Error("running"), { name: "RatingListImportError", code: "DOWNLOAD_RUNNING" }));
    return NextResponse.json({ job: ratingJob() }, { status: 202 });
  } catch (err) {
    return failureResponse(err);
  }
});

export const DELETE = route("DELETE /api/offline/local/rating-lists", { ns: "common" }, async (request) => {
  const { ctx } = await requireLocalOwner();
  const remoteId = new URL(request.url).searchParams.get("remoteId") ?? "";
  const { deleteDownloadedList } = await import("@/lib/offline/binary-rating-lists");
  const { ratingJob } = await import("@/lib/offline/background-sync");
  if (ratingJob()?.state === "running" && ratingJob()?.remoteId === remoteId) {
    return failureResponse(Object.assign(new Error("running"), { name: "RatingListImportError", code: "DOWNLOAD_RUNNING" }));
  }
  return NextResponse.json({ removed: await deleteDownloadedList(ctx.client, remoteId) });
});
