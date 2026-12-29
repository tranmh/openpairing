import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { broadcastSourceSchema } from "@/lib/validations/broadcast";
import { generateIngestToken, hashIngestToken } from "@/lib/broadcast/ingest-token";
import { authed, parseBody, route } from "@/lib/api/route";

// ingestToken stays server-side; everything else is arbiter-visible config.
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

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/broadcast/sources",
  { ns: "apiError" },
  async (_request, { id }) => {
    authed(await requireTournamentAccess(id));

    const sources = await db.broadcastSource.findMany({
      where: { tournamentId: id },
      select: SOURCE_SELECT,
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json(sources);
  },
);

export const POST = route<Params>(
  "POST /api/tournaments/[id]/broadcast/sources",
  { ns: "apiError" },
  async (request, { id }) => {
    const tE = await getTranslations("apiError");
    const { session } = authed(await requireTournamentAccess(id));

    const input = await parseBody(request, broadcastSourceSchema, {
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

    // LIVECHESS sources get a venue-relay ingest token (plaintext returned
    // once; only the hash is stored). Harmless for the direct-WS topology.
    const relayToken = input.kind === "LIVECHESS" ? generateIngestToken() : null;

    const source = await db.$transaction(async (tx) => {
      const created = await tx.broadcastSource.create({
        data: {
          tournamentId: id,
          kind: input.kind,
          url: input.url,
          pollSeconds: input.pollSeconds,
          roundId: input.roundId,
          boardMapping: input.boardMapping ?? undefined,
          suggestResults: input.suggestResults,
          ingestToken: relayToken ? hashIngestToken(relayToken) : null,
        },
        select: SOURCE_SELECT,
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "BROADCAST_SOURCE_CREATED",
          entity: { type: "BroadcastSource", id: created.id },
          after: { kind: created.kind, url: created.url, pollSeconds: created.pollSeconds },
        },
        tx,
      );
      return created;
    });

    // For LIVECHESS, include the PLAINTEXT token once (relay config); never
    // expose the field otherwise (the hash is never returned).
    const responseBody = relayToken ? { ...source, ingestToken: relayToken } : source;
    return NextResponse.json(responseBody, { status: 201 });
  },
);
