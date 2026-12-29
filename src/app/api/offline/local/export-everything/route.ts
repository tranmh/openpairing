import { route } from "@/lib/api/route";
import { requireLocalOwner } from "../_shared";

/**
 * "Export everything" (docs/plans/offline-single-binary.md, Phase 5 A): one
 * zip, streamed, with every tournament's backup JSON (importable on any
 * OpenPairing), the events and a manifest (src/lib/offline/export-everything.ts).
 * Offline profile only, the local owner, the browser session only.
 */
export const GET = route("GET /api/offline/local/export-everything", { ns: "common" }, async () => {
  await requireLocalOwner();
  const { exportEverythingEntries, zipStream } = await import("@/lib/offline/export-everything");
  const { offlineAppVersion } = await import("@/lib/offline/installation");
  const now = new Date();
  const stamp = now.toISOString().slice(0, 16).replace(/[-:T]/g, "");
  return new Response(zipStream(exportEverythingEntries(offlineAppVersion(), now)), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="openpairing-export-${stamp}.zip"`,
      "Cache-Control": "no-store",
    },
  });
});
