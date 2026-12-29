import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { isKnockoutTournament } from "@/lib/tournament-types";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { seedingSchema } from "@/lib/validations/player";
import { authed, blocked, exit, route, validate } from "@/lib/api/route";
import { lockTournamentPlayers } from "@/lib/rounds/lock";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string };

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/players/seeding",
  { ns: "common" },
  async (request, { id }) => {
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    const tournament = await db.tournament.findUnique({ where: { id } });
    if (!tournament) {
      return NextResponse.json({ error: tE("tournamentNotFound") }, { status: 404 });
    }

    if (!isKnockoutTournament(tournament.type)) {
      return NextResponse.json(
        { error: tApi("manualSeedingKnockoutOnly") },
        { status: 400 },
      );
    }

    if (tournament.koSeedingMethod !== "MANUAL") {
      return NextResponse.json(
        { error: tApi("manualSeedingRequiresManualMode") },
        { status: 400 },
      );
    }

    const existingRound = await db.round.findFirst({
      where: { tournamentId: id, status: { not: "PENDING" } },
      select: { id: true },
    });
    // The bracket was drawn from the seeding when round 1 was paired: the
    // explained KO_SEEDING_AFTER_START block (class ii,
    // docs/plans/arbiter-flexibility.md, Phase 4).
    if (existingRound) {
      blocked(
        {
          code: "KO_SEEDING_AFTER_START",
          error: { ns: "tournamentApi", key: "manualSeedingAfterRoundsBlocked" },
        },
        id,
      );
    }

    const body = await request.json().catch(() => ({}));
    const { playerIds } = validate(seedingSchema, body, {
      ns: "apiError",
      key: "validationFailed",
    });
    const uniqueIds = new Set(playerIds);
    if (uniqueIds.size !== playerIds.length) {
      return NextResponse.json(
        { error: tApi("manualSeedingDuplicateIds") },
        { status: 400 },
      );
    }

    const players = await db.player.findMany({
      where: { tournamentId: id },
      select: { id: true, startingRank: true },
    });
    const tournamentPlayerIds = new Set(players.map((p) => p.id));

    for (const pid of playerIds) {
      if (!tournamentPlayerIds.has(pid)) {
        return NextResponse.json(
          { error: tApi("manualSeedingUnknownPlayer", { playerId: pid }) },
          { status: 400 },
        );
      }
    }
    if (playerIds.length !== players.length) {
      return NextResponse.json(
        { error: tApi("manualSeedingMissingPlayers") },
        { status: 400 },
      );
    }

    const previousRanks = new Map(players.map((p) => [p.id, p.startingRank]));

    await db.$transaction(async (tx) => {
      // Every player first, in one statement (global lock order,
      // src/lib/rounds/lock.ts): the per-player writes below must not hold
      // some rows while waiting for others that round-1 generation's rating
      // snapshot or a player deletion's FOR UPDATE already holds.
      const locked = await lockTournamentPlayers(tx, id);
      // Under the lock, as new statements: a round 1 generated while this
      // waited (it held every player from its rating snapshot until commit)
      // answers the pre-check's 409; a player deleted or added meanwhile
      // answers the roster checks' 400 (not a P2025 500). The exits roll back.
      const roundNow = await tx.round.findFirst({
        where: { tournamentId: id, status: { not: "PENDING" } },
        select: { id: true },
      });
      if (roundNow) {
        // The pre-check's explained block (class ii), rolled back.
        blocked(
          {
            code: "KO_SEEDING_AFTER_START",
            error: { ns: "tournamentApi", key: "manualSeedingAfterRoundsBlocked" },
          },
          id,
        );
      }
      const lockedIds = new Set(locked);
      const gone = playerIds.find((pid) => !lockedIds.has(pid));
      if (gone) {
        exit(NextResponse.json({ error: tApi("manualSeedingUnknownPlayer", { playerId: gone }) }, { status: 400 }));
      }
      if (locked.length !== playerIds.length) {
        exit(NextResponse.json({ error: tApi("manualSeedingMissingPlayers") }, { status: 400 }));
      }

      // Two-phase update: first park every player at a unique offset above
      // the current max so the unique (tournamentId, startingRank) constraint
      // can't bite mid-loop. Then assign the final 1..N values.
      const offset = players.length + 100;
      for (let i = 0; i < playerIds.length; i++) {
        await tx.player.update({
          where: { id: playerIds[i] },
          data: { startingRank: offset + i + 1 },
        });
      }
      for (let i = 0; i < playerIds.length; i++) {
        await tx.player.update({
          where: { id: playerIds[i] },
          data: { startingRank: i + 1 },
        });
      }

      const changes = playerIds.map((pid, i) => ({
        playerId: pid,
        old: previousRanks.get(pid) ?? 0,
        new: i + 1,
      })).filter((c) => c.old !== c.new);

      if (changes.length > 0) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "STARTING_RANK_REGENERATED",
            entity: { type: "tournament", id },
            meta: { ranks: changes, reason: "manual-seeding" },
          },
          tx,
        );
      }
    }, ROUND_WRITE_TX);

    const updated = await db.player.findMany({
      where: { tournamentId: id },
      orderBy: { startingRank: "asc" },
      select: { id: true, name: true, startingRank: true },
    });

    return NextResponse.json(updated);
  },
);
