import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { canManageTournaments, requireAuth } from "@/lib/auth-helpers";
import { authed, exit, route } from "@/lib/api/route";
import { noteSyncActor, tracked } from "@/lib/offline/activity";
import { readDownloadManifest } from "@/lib/offline/downloads/read";
import { readSyncVersion } from "@/lib/offline/sync-payload";
import { isSyncServerOn } from "@/lib/offline/sync-server";

/**
 * What the offline app checks when the arbiter connects (docs/plans/offline-
 * single-binary.md, Phase 3b, A.3): who the token belongs to, whether this
 * server syncs (404 otherwise — isolation rule 4), its sync version (the
 * binary refuses to sync on a mismatch before any push), the current
 * release of the offline app (the binary shows "update available"), and the
 * checkouts this user holds (the binary offers "download again" for one it
 * does not have — the crash between the checkout and the local import).
 * Cookie or personal API token; reads only. Recorded per account as
 * `connect` (a success at most once an hour per installation: the binary
 * asks on every page of its "take offline" list; the 404 of a server that
 * does not sync is not recorded).
 */
export const GET = tracked("connect", route("GET /api/offline/server", { ns: "common" }, async (request) => {
  const { user } = authed(await requireAuth());
  if (!(await isSyncServerOn({ heldBy: user.id }))) exit(new NextResponse(null, { status: 404 }));
  noteSyncActor(request, { userId: user.id });
  const [account, serverVersion, manifest, tournaments, events] = await Promise.all([
    db.user.findUnique({ where: { id: user.id }, select: { id: true, name: true, email: true, role: true } }),
    readSyncVersion(db),
    readDownloadManifest(),
    db.tournament.findMany({
      where: { checkedOutById: user.id },
      select: { id: true, name: true, checkedOutDevice: true, checkedOutAt: true, syncRevision: true, syncState: true },
      orderBy: { checkedOutAt: "asc" },
    }),
    db.event.findMany({
      where: { checkedOutById: user.id },
      select: { id: true, name: true, checkedOutDevice: true, checkedOutAt: true, syncRevision: true },
      orderBy: { checkedOutAt: "asc" },
    }),
  ]);
  const release = manifest.state === "available" ? { version: manifest.manifest.version, downloadUrl: "/download" } : null;
  // A tournament checked out with its event is listed as the event.
  const own = tournaments.filter((t) => !/"eventId":"/.test(t.syncState ?? ""));
  return NextResponse.json({
    account: { id: user.id, name: account?.name ?? null, email: account?.email ?? null, role: account?.role ?? user.role },
    canManageTournaments: canManageTournaments(user.role),
    serverVersion,
    release,
    checkouts: [
      ...own.map((t) => ({ kind: "tournament" as const, id: t.id, name: t.name, device: t.checkedOutDevice, since: t.checkedOutAt?.toISOString() ?? null, syncRevision: t.syncRevision })),
      ...events.map((e) => ({ kind: "event" as const, id: e.id, name: e.name, device: e.checkedOutDevice, since: e.checkedOutAt?.toISOString() ?? null, syncRevision: e.syncRevision })),
    ],
  });
}));
