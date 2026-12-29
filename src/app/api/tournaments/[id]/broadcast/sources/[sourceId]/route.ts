import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { broadcastSourceUpdateSchema } from "@/lib/validations/broadcast";
import { authed, parseBody, route } from "@/lib/api/route";

const SOURCE_SELECT = {
  id: true,
  kind: true,
  status: true,
  url: true,
  pollSeconds: true,
  boardMapping: true,
  suggestResults: true,
  lastPolledAt: true,
  lastError: true,
  roundId: true,
  createdAt: true,
  updatedAt: true,
} as const;

type Params = { id: string; sourceId: string };

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/broadcast/sources/[sourceId]",
  { ns: "apiError" },
  async (request, { id, sourceId }) => {
    const tE = await getTranslations("apiError");
    const { session } = authed(await requireTournamentAccess(id));

    const source = await db.broadcastSource.findFirst({
      where: { id: sourceId, tournamentId: id },
    });
    if (!source) {
      return NextResponse.json({ error: tE("broadcastSourceNotFound") }, { status: 404 });
    }

    const input = await parseBody(request, broadcastSourceUpdateSchema, {
      ns: "apiError",
      key: "validationFailed",
    });

    if (input.roundId) {
      const round = await db.round.findFirst({
        where: { id: input.roundId, tournamentId: id },
        select: { id: true },
      });
      if (!round) {
        return NextResponse.json({ error: tE("broadcastRoundNotFound") }, { status: 400 });
      }
    }

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.broadcastSource.update({
        where: { id: sourceId },
        data: {
          ...(input.url !== undefined ? { url: input.url } : {}),
          ...(input.pollSeconds !== undefined ? { pollSeconds: input.pollSeconds } : {}),
          ...(input.roundId !== undefined ? { roundId: input.roundId } : {}),
          ...(input.boardMapping !== undefined ? { boardMapping: input.boardMapping ?? undefined } : {}),
          ...(input.suggestResults !== undefined ? { suggestResults: input.suggestResults } : {}),
          // Resuming clears the sticky error state.
          ...(input.status !== undefined
            ? { status: input.status, ...(input.status === "ACTIVE" ? { lastError: null } : {}) }
            : {}),
        },
        select: SOURCE_SELECT,
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "BROADCAST_SOURCE_UPDATED",
          entity: { type: "BroadcastSource", id: sourceId },
          before: {
            url: source.url,
            pollSeconds: source.pollSeconds,
            status: source.status,
            suggestResults: source.suggestResults,
          },
          after: {
            url: row.url,
            pollSeconds: row.pollSeconds,
            status: row.status,
            suggestResults: row.suggestResults,
          },
        },
        tx,
      );
      return row;
    });

    return NextResponse.json(updated);
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/broadcast/sources/[sourceId]",
  { ns: "apiError" },
  async (_request, { id, sourceId }) => {
    const tE = await getTranslations("apiError");
    const { session } = authed(await requireTournamentAccess(id));

    const source = await db.broadcastSource.findFirst({
      where: { id: sourceId, tournamentId: id },
      select: { id: true, kind: true, url: true },
    });
    if (!source) {
      return NextResponse.json({ error: tE("broadcastSourceNotFound") }, { status: 404 });
    }

    await db.$transaction(async (tx) => {
      await tx.broadcastSource.delete({ where: { id: sourceId } });
      // Games cascade away — public viewers must refetch.
      await tx.tournament.update({
        where: { id },
        data: { broadcastRevision: { increment: 1 } },
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "BROADCAST_SOURCE_DELETED",
          entity: { type: "BroadcastSource", id: sourceId },
          before: { kind: source.kind, url: source.url },
        },
        tx,
      );
    });

    return NextResponse.json({ ok: true });
  },
);
