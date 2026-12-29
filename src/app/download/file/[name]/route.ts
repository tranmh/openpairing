import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { isOfflineProfile } from "@/lib/offline/profile";

type Params = { name: string };

/**
 * The /download page's buttons (docs/plans/offline-single-binary.md, Phase
 * 3c): count the started download (version, platform, UTC day) and answer a
 * 302 to `/downloads/<name>`, where Caddy serves the bytes. Only a file the
 * current manifest names (no open redirect, no path: the target is built
 * from the manifest's own entry); anything else is a 404. Not counted: a
 * `Range` that does not start at byte 0 (a resume), an obvious robot, the
 * statistics switched off (`offline.statsEnabled`) — the redirect happens
 * anyway. `Cache-Control: no-store`, so no cache in front swallows the count.
 * The direct `/downloads/…` URLs stay uncounted. 404 in the offline profile
 * (its download page links the files directly).
 */
export const GET = route<Params>("GET /download/file/[name]", { ns: "common" }, async (request, { name }) => {
  const notFound = () => new NextResponse(null, { status: 404, headers: { "cache-control": "no-store" } });
  if (isOfflineProfile()) return notFound();
  const { readDownloadManifest } = await import("@/lib/offline/downloads/read");
  const { downloadHref } = await import("@/lib/offline/downloads/manifest");
  const read = await readDownloadManifest();
  if (read.state !== "available") return notFound();
  const file = read.manifest.files.find((f) => f.name === name);
  if (!file) return notFound();
  const stats = await import("@/lib/offline/stats");
  if (stats.isDownloadStart(request.headers.get("range")) && !stats.isLikelyBot(request.headers.get("user-agent"))) {
    await stats.countDownload(read.manifest.version, file.target);
  }
  return new NextResponse(null, {
    status: 302,
    headers: { location: downloadHref(file.name), "cache-control": "no-store" },
  });
});
