import { NextResponse } from "next/server";
import { z } from "zod";
import { route, validate } from "@/lib/api/route";
import { failureResponse, requireLocalOwner } from "../_shared";

/**
 * "Take offline" list (docs/plans/offline-single-binary.md, Phase 3b, B):
 * the connected user's tournaments or events on openpairing.org, one page
 * at a time (a search against an external pool: paginated, the server's own
 * list routes with the token), each with what this laptop can do with it
 * (`remoteRowState`: available / held here / held here but missing →
 * "download again" / held by someone else).
 */
const query = z.object({
  kind: z.enum(["tournament", "event"]).default("tournament"),
  page: z.coerce.number().int().min(1).default(1),
  q: z.string().trim().max(200).optional(),
});

const PAGE_SIZE = 20;

export const GET = route("GET /api/offline/local/remote", { ns: "common" }, async (request) => {
  const { ctx } = await requireLocalOwner();
  const p = new URL(request.url).searchParams;
  const q = validate(query, { kind: p.get("kind") ?? undefined, page: p.get("page") ?? undefined, q: p.get("q") || undefined }, { ns: "common", key: "validationFailed" });
  const { connectedClient } = await import("@/lib/offline/binary-sync");
  const { remoteRowState } = await import("@/lib/offline/sync");
  try {
    const sync = await connectedClient(ctx);
    const info = await sync.serverInfo();
    const held = new Map(info.checkouts.filter((c) => c.kind === q.kind).map((c) => [c.id, c]));
    const { rows, total } =
      q.kind === "tournament"
        ? await (async () => {
            const list = await sync.listTournaments({ page: q.page, pageSize: PAGE_SIZE, search: q.q });
            return { total: list.total, rows: list.tournaments.map((t) => ({ id: t.id, name: t.name, detail: t.type, status: t.status })) };
          })()
        : await (async () => {
            const list = await sync.listEvents({ page: q.page, pageSize: PAGE_SIZE, search: q.q });
            return { total: list.total, rows: list.items.map((e) => ({ id: e.id, name: e.name, detail: String(e.tournamentCount), status: null })) };
          })();
    const ids = rows.map((r) => r.id);
    const local = new Set(
      (q.kind === "tournament"
        ? await ctx.client.tournament.findMany({ where: { id: { in: ids } }, select: { id: true } })
        : await ctx.client.event.findMany({ where: { id: { in: ids } }, select: { id: true } })
      ).map((r) => r.id),
    );
    const items = rows.map((r) => {
      const h = held.get(r.id);
      return {
        ...r,
        state: remoteRowState({ checkedOut: Boolean(h), holderId: h ? info.account.id : null, device: h?.device ?? null }, { userId: info.account.id, device: ctx.device }, local.has(r.id)),
        heldDevice: h?.device ?? null,
      };
    });
    return NextResponse.json({ items, page: q.page, pageSize: PAGE_SIZE, total });
  } catch (err) {
    return failureResponse(err);
  }
});
