import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { forbiddenPairsPutSchema } from "@/lib/validations/forbidden-pair";
import { requireTournamentAccess, requireTournamentReadAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { assertFideModeAllows, revokeFideMode } from "@/lib/fide-mode";
import { getTranslations } from "next-intl/server";
import { authed, exit, pass, readJson, route, validate } from "@/lib/api/route";
import { lockTournamentPlayers } from "@/lib/rounds/lock";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/forbidden-pairs",
  { ns: "common" },
  async (_request, { id }) => {
    authed(await requireTournamentReadAccess(id));

    const pairs = await db.forbiddenPair.findMany({
      where: { tournamentId: id },
      include: {
        player1: { select: { id: true, name: true, startingRank: true } },
        player2: { select: { id: true, name: true, startingRank: true } },
      },
      orderBy: { player1: { startingRank: "asc" } },
    });

    return NextResponse.json(pairs);
  },
);

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/forbidden-pairs",
  { ns: "common" },
  async (request, { id }) => {
    const { permission, session } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));
    const body = await readJson(request);
    const input = validate(forbiddenPairsPutSchema, body, { ns: "apiError", key: "invalidInput" });

    // FIDE Mode hard lock: creating a forbidden pair is a pairing constraint
    // outside C.04 and is blocked while ACTIVE. Removing pairs only makes the
    // pairing MORE conformant, so a request that adds no new pair (pure
    // deletion, or a no-op resave) passes without break-glass. `breakGlass:
    // true` revokes the mode (inside the transaction below) and proceeds.
    let fideModeRevoke = false;
    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { fideMode: true },
    });
    if (tournament?.fideMode === "ACTIVE") {
      const existing = await db.forbiddenPair.findMany({
        where: { tournamentId: id },
        select: { player1Id: true, player2Id: true },
      });
      const pairKey = (a: string, b: string) => [a, b].sort().join("|");
      const existingKeys = new Set(
        existing.map((p) => pairKey(p.player1Id, p.player2Id)),
      );
      const addsPair = input.pairs.some(
        (p) => !existingKeys.has(pairKey(p.player1Id, p.player2Id)),
      );
      if (addsPair) {
        // FIDE-mode hard lock: throws ApiError 409 FIDE_MODE_LOCKED, which
        // route() answers with { error, code } so the client can offer the
        // break-glass confirmation instead of a generic failure toast.
        fideModeRevoke = assertFideModeAllows(
          tournament,
          "FORBIDDEN_PAIRS",
          (body as { breakGlass?: unknown }).breakGlass === true,
        );
      }
    }

    // Replace all forbidden pairs for this tournament
    await db.$transaction(async (tx) => {
      // Global lock order (src/lib/rounds/lock.ts): the tournament's players
      // first, in one statement — the new pairs take the key share of the
      // players they name, and a restore or player deletion holds players
      // FOR UPDATE before it deletes forbidden pairs — then the pair rows,
      // the Tournament row (FIDE break-glass revoke) last.
      const playerIds = new Set(await lockTournamentPlayers(tx, id));
      // Both players of every pair must belong to this tournament: the
      // Player FK alone accepts a player of another tournament (a pair no
      // pairing here could ever honour) and answers an unknown id (a player
      // deleted in another tab) with a foreign-key failure, a 500. Checked
      // against the rows just locked, so a deletion cannot slip in between.
      if (input.pairs.some((p) => !playerIds.has(p.player1Id) || !playerIds.has(p.player2Id))) {
        exit(
          NextResponse.json(
            { error: (await getTranslations("tournamentApi"))("playersNotInTournament") },
            { status: 400 },
          ),
        );
      }
      const before = await tx.forbiddenPair.findMany({
        where: { tournamentId: id },
        select: { player1Id: true, player2Id: true },
      });
      await tx.forbiddenPair.deleteMany({ where: { tournamentId: id } });

      if (input.pairs.length > 0) {
        await tx.forbiddenPair.createMany({
          data: input.pairs.map((p) => ({
            tournamentId: id,
            player1Id: p.player1Id,
            player2Id: p.player2Id,
          })),
        });
      }
      if (fideModeRevoke) {
        await revokeFideMode(tx, id, userActor(session), "FORBIDDEN_PAIRS");
      }
      const auditType = input.pairs.length >= before.length ? "FORBIDDEN_PAIR_ADDED" : "FORBIDDEN_PAIR_REMOVED";
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: auditType,
          entity: { type: "tournament", id },
          before: { pairs: before },
          after: { pairs: input.pairs },
        },
        tx,
      );
    });

    // Return updated list
    const pairs = await db.forbiddenPair.findMany({
      where: { tournamentId: id },
      include: {
        player1: { select: { id: true, name: true, startingRank: true } },
        player2: { select: { id: true, name: true, startingRank: true } },
      },
      orderBy: { player1: { startingRank: "asc" } },
    });

    return NextResponse.json(pairs);
  },
);
