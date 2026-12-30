import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireClubRatingAccess } from "@/lib/auth-helpers";
import { authed, parseBody, route } from "@/lib/api/route";
import { clubRowNotFound } from "@/lib/api/club-rating";
import { clubTournamentPlayerSchema } from "@/lib/validations/club-rating";

type Params = { id: string; tournamentId: string };

/** Say which member a player of the tournament is (`memberId` null: none; `auto`: match by identity again). */
export const PUT = route<Params>(
  "PUT /api/league/clubs/[id]/rating-tournaments/[tournamentId]/players",
  { ns: "common" },
  async (request, { id, tournamentId }) => {
    authed(await requireClubRatingAccess(id, { adminOnly: true }));
    const { playerId, memberId = null, auto } = await parseBody(request, clubTournamentPlayerSchema, { ns: "common", key: "validationFailed" });
    const [link, player, member] = await Promise.all([
      db.clubTournament.findFirst({ where: { clubId: id, tournamentId }, select: { id: true } }),
      db.player.findFirst({ where: { id: playerId, tournamentId }, select: { id: true } }),
      memberId ? db.clubMember.findFirst({ where: { id: memberId, clubId: id }, select: { id: true } }) : null,
    ]);
    if (!link || !player || (memberId && !member)) return clubRowNotFound();
    const key = { clubTournamentId: link.id, playerId };
    if (auto) await db.clubTournamentPlayer.deleteMany({ where: key });
    else await db.clubTournamentPlayer.upsert({ where: { clubTournamentId_playerId: key }, create: { ...key, memberId }, update: { memberId } });
    return NextResponse.json({ success: true });
  },
);
