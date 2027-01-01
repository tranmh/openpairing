import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { schedulePutSchema } from "@/lib/validations/schedule";
import { requireTournamentAccess, requireTournamentReadAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { authed, parseBody, pass, route } from "@/lib/api/route";
import { lockTournamentRow } from "@/lib/rounds/lock";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/schedule",
  { ns: "common" },
  async (_request, { id }) => {
    authed(await requireTournamentReadAccess(id));

    const schedules = await db.roundSchedule.findMany({
      where: { tournamentId: id },
      orderBy: { roundNumber: "asc" },
      select: {
        roundNumber: true,
        dateTime: true,
      },
    });

    return NextResponse.json({ schedules });
  },
);

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/schedule",
  { ns: "common" },
  async (request, { id }) => {
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");

    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { rounds: true },
    });
    if (!tournament) {
      return NextResponse.json(
        { error: tE("tournamentNotFound") },
        { status: 404 },
      );
    }

    const validated = await parseBody(request, schedulePutSchema, {
      ns: "common",
      key: "validationFailed",
    });

    // Validate round numbers are within range
    for (const item of validated.schedules) {
      if (item.roundNumber > tournament.rounds) {
        return NextResponse.json(
          { error: tApi("roundExceedsTournamentRounds", { roundNumber: item.roundNumber, maxRounds: tournament.rounds }) },
          { status: 400 },
        );
      }
    }

    // Replace all schedules in a transaction
    await db.$transaction(async (tx) => {
      // The Tournament row: the serialization point of the RoundSchedule
      // writers (this PUT, a league's match-day PUT and season calendar —
      // team leagues, Phase 3 review finding 18), so two of them never race
      // to create one round's row.
      await lockTournamentRow(tx, id);
      const before = await tx.roundSchedule.findMany({
        where: { tournamentId: id },
        orderBy: { roundNumber: "asc" },
        select: { roundNumber: true, dateTime: true },
      });
      // The listed rounds keep their row (team leagues, Phase 3: a central
      // round's flag and venue, and the calendar SEQUENCE of a date left
      // unchanged, live on it); a round not listed loses its date.
      const listed = new Set(validated.schedules.map((s) => s.roundNumber));
      const kept = new Map(before.map((b) => [b.roundNumber, b.dateTime.getTime()]));
      await tx.roundSchedule.deleteMany({
        where: { tournamentId: id, roundNumber: { notIn: [...listed] } },
      });
      for (const s of validated.schedules) {
        const dateTime = new Date(s.dateTime);
        // The form knows minutes; a round started by the clock (seconds) keeps its start.
        const old = kept.get(s.roundNumber);
        if (old !== undefined && Math.floor(old / 60_000) * 60_000 === dateTime.getTime()) continue;
        if (old === dateTime.getTime()) continue;
        await tx.roundSchedule.upsert({
          where: { tournamentId_roundNumber: { tournamentId: id, roundNumber: s.roundNumber } },
          create: { tournamentId: id, roundNumber: s.roundNumber, dateTime },
          update: { dateTime, pausedAt: null },
        });
      }
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "SCHEDULE_UPDATED",
          entity: { type: "tournament", id },
          before: { schedules: before },
          after: { schedules: validated.schedules },
        },
        tx,
      );
    });

    const updated = await db.roundSchedule.findMany({
      where: { tournamentId: id },
      orderBy: { roundNumber: "asc" },
      select: { roundNumber: true, dateTime: true },
    });

    return NextResponse.json({ schedules: updated });
  },
);
