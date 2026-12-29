import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { verifyInternalBearer } from "@/lib/internal-auth";
import { route } from "@/lib/api/route";

const HEARTBEAT_ID = "singleton";

const bodySchema = z.object({
  status: z.enum(["success", "failure"]),
  filename: z.string().max(256).optional(),
  sizeBytes: z.number().int().nonnegative().optional(),
  error: z.string().max(8192).optional(),
});

function authorized(req: NextRequest): boolean {
  // Shared fail-closed, timing-safe Bearer check for /api/internal/* (BUG-024).
  return verifyInternalBearer(req, "BACKUP_STATUS_SECRET");
}

export const POST = route<Record<string, never>, NextRequest>(
  "POST /api/internal/backup-status",
  { ns: "common" },
  async (req) => {
    // Internal-only endpoint consumed by the db-backup.sh script via a shared
    // Bearer secret. Errors are read by ops tooling, not humans, so technical
    // English is intentional here.
    if (!authorized(req)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let payload: z.infer<typeof bodySchema>;
    try {
      payload = bodySchema.parse(await req.json());
    } catch (err) {
      return NextResponse.json(
        { error: "Invalid body", details: err instanceof Error ? err.message : String(err) },
        { status: 400 },
      );
    }

    if (payload.status === "success") {
      await db.backupHeartbeat.upsert({
        where: { id: HEARTBEAT_ID },
        create: {
          id: HEARTBEAT_ID,
          lastSuccessAt: new Date(),
          lastFilename: payload.filename ?? null,
          lastSizeBytes: payload.sizeBytes ?? null,
        },
        update: {
          lastSuccessAt: new Date(),
          lastFilename: payload.filename ?? null,
          lastSizeBytes: payload.sizeBytes ?? null,
        },
      });
      return NextResponse.json({ ok: true });
    }

    // failure
    await notifyAdmin({
      category: "BACKUP_FAILED",
      fingerprintKey: `backup-script|${payload.error?.split("\n")[0] ?? "unknown"}`,
      error: payload.error,
      context: { source: "db-backup.sh", filename: payload.filename },
    });
    return NextResponse.json({ ok: true });
  },
);
