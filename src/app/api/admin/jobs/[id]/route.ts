import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { getBufferedOutput } from "@/lib/jobs/runner";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/admin/jobs/[id]",
  { ns: "apiError" },
  async (_request, { id }) => {
    const t = await getTranslations("apiError");
    authed(await requireAdmin());

    const run = await db.jobRun.findUnique({
      where: { id },
      select: {
        id: true,
        kind: true,
        trigger: true,
        status: true,
        startedAt: true,
        finishedAt: true,
        output: true,
        error: true,
        metadata: true,
        triggeredBy: { select: { id: true, name: true, email: true } },
      },
    });

    if (!run) {
      return NextResponse.json({ error: t("notFound") }, { status: 404 });
    }

    // For a still-RUNNING job, the in-memory buffer is fresher than the
    // debounced DB column. Prefer the buffer if it exists.
    const liveBuffer = run.status === "RUNNING" ? getBufferedOutput(id) : "";
    const output = liveBuffer.length > run.output.length ? liveBuffer : run.output;

    return NextResponse.json({ ...run, output });
  },
);
