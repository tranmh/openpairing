import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { parseBody, route } from "@/lib/api/route";
import { lineupRefusal } from "@/lib/league/lineup-route";
import { ackSearchParams, parseAcknowledgements, pickBlockToAnswer } from "@/lib/blocks/acks";
import { lockClubSquad, writeRanks } from "@/lib/league/squad-apply";
import { judgeSquadWrite, loadSquadRuleContext } from "@/lib/league/squad-checks";
import { requireSquadSeason, squadAccessForClub, squadAccessPrecheck, squadBlocked, squadTeamsLabel } from "@/lib/league/squad-route";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { squadOrderSchema } from "@/lib/validations/lineup";

type Params = { id: string };

/**
 * A club's list in a new rank order: every entry of the club, once (400
 * `squadOrderMismatch` otherwise). Ranks become 1..n in that order. A lineup
 * already stored keeps the ranks it was saved with; the next check reads
 * the new order. The director or an admin of the club (Phase 5).
 *
 * Phase 5 review M3: the rank is board order, a fact the director decided
 * on. When a club admin reorders, every decided entry (APPROVED / REJECTED)
 * whose rank changes goes back to PENDING (the director approves the new
 * order); before round 1 after the squad deadline a club admin's reorder is
 * SQUAD_AFTER_DEADLINE, from round 1 outside the window a plain 409. Once a
 * team's division has started, changing the order within its list is
 * SQUAD_MOVE_AFTER_START (§ 12 (2) Satz 4, class i for the director), and a
 * reorder that breaks the top-boards rule (§ 12 (1) Satz 3) is
 * SQUAD_TOP_BOARDS_RATING. Narrower rules
 * ("only the moved entry") would let a club admin move an approved regular
 * above others by moving the others down.
 */
export const PUT = route<Params>("PUT /api/league/seasons/[id]/squads/order", { ns: "common" }, async (request, { id }) => {
  const pre = await squadAccessPrecheck(id);
  const season = await requireSquadSeason(id);
  const body = await parseBody(request, squadOrderSchema, { ns: "common", key: "validationFailed" });
  const access = await squadAccessForClub(pre, id, body.leagueClubId);
  const now = new Date();
  const acks = access.via === "director" ? parseAcknowledgements({ searchParams: ackSearchParams(request), body }) : new Set<string>();
  await db.$transaction(async (tx) => {
    const list = await lockClubSquad(tx, id, body.leagueClubId);
    const ids = new Set(list.map((r) => r.id));
    if (body.entryIds.length !== list.length || new Set(body.entryIds).size !== list.length || !body.entryIds.every((e) => ids.has(e))) {
      return lineupRefusal("squadOrderMismatch");
    }
    const rankOf = new Map(list.map((r) => [r.id, r.rank]));
    const moved = body.entryIds.filter((e, i) => rankOf.get(e) !== i + 1);
    if (moved.length > 0) {
      const ctx = await loadSquadRuleContext(tx, id);
      const newRank = new Map(body.entryIds.map((e, i) => [e, i + 1]));
      const after = ctx.entries.map((e) => (newRank.has(e.id) ? { ...e, rank: newRank.get(e.id)! } : e));
      const judged = await judgeSquadWrite(tx, ctx, {
        eventId: id,
        via: access.via,
        after,
        written: moved,
        clubId: body.leagueClubId,
        season,
        now,
        name: ctx.entries.find((e) => e.id === moved[0])?.name ?? "",
        timing: "clubAdmin",
        label: await squadTeamsLabel(access, ctx),
      });
      if (judged.refusal) return lineupRefusal(judged.refusal.key, judged.refusal.params, 409);
      const answer = pickBlockToAnswer(judged.blocks, acks);
      if (answer) await squadBlocked(access, answer, id);
    }
    if (access.via === "clubAdmin" && moved.length > 0) {
      await tx.squadEntry.updateMany({
        where: { id: { in: moved }, status: { not: "PENDING" } },
        data: { status: "PENDING", approvedAt: null, approvedById: null },
      });
    }
    // No unique index on the rank: the rows are rewritten in place.
    await writeRanks(tx, body.entryIds.map((e) => ({ id: e, rank: rankOf.get(e)! })));
  }, TOURNAMENT_WRITE_TX);
  return NextResponse.json({ ok: true });
});
