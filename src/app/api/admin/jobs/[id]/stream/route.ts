import { getTranslations } from "next-intl/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { getEmitter, getBufferedOutput } from "@/lib/jobs/runner";
import { authed, route } from "@/lib/api/route";

export const dynamic = "force-dynamic";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/admin/jobs/[id]/stream",
  { ns: "apiError" },
  async (_request, { id }) => {
    const t = await getTranslations("apiError");
    authed(await requireAdmin());

    const run = await db.jobRun.findUnique({
      where: { id },
      select: { id: true, status: true, output: true },
    });

    if (!run) {
      return new Response(t("notFound"), { status: 404 });
    }

    const stream = new ReadableStream({
      start(controller) {
        const send = (eventName: string, data: unknown) => {
          controller.enqueue(
            new TextEncoder().encode(
              `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`,
            ),
          );
        };

        // 1) Catch-up: send the persisted+live buffer that already exists.
        const buffer = run.status === "RUNNING" ? getBufferedOutput(id) || run.output : run.output;
        send("snapshot", { output: buffer, status: run.status });

        // 2) If terminal already, close immediately.
        if (run.status !== "RUNNING") {
          send("end", { status: run.status });
          controller.close();
          return;
        }

        // 3) Live tail.
        const emitter = getEmitter(id);
        if (!emitter) {
          // Race: status was RUNNING when we read, but the in-memory emitter
          // is gone. Re-read status and send terminal event from the DB.
          void db.jobRun
            .findUnique({ where: { id }, select: { status: true } })
            .then((latest) => {
              send("end", { status: latest?.status ?? "FAILED" });
              controller.close();
            });
          return;
        }

        const onLine = (line: string) => send("line", line);
        const onEnd = (payload: { status: string; error?: string; metadata?: unknown }) => {
          send("end", payload);
          emitter.off("line", onLine);
          emitter.off("end", onEnd);
          controller.close();
        };

        emitter.on("line", onLine);
        emitter.on("end", onEnd);
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  },
);
