import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { accessSlipIssueSchema as issueSchema, accessSlipRevokeSchema as revokeSchema } from "@/lib/validations/access-slips";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { createWalkInToken } from "@/lib/magic-link";
import { getTranslations } from "next-intl/server";
import { authed, route, validate } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { formatSlipCode, slipAccessPath } from "@/lib/access-slips/code";
import { playersToIssue } from "@/lib/access-slips/policy";
import { issueSlips, revokeSlips, slipsPrintedFor, validSlips } from "@/lib/access-slips/store";
import { slipLinkBase } from "@/lib/access-slips/link-base";

type Params = { id: string };

/**
 * Walk-in slips and access slips (docs/plans/offline-single-binary.md,
 * Phase 4 C).
 *
 * POST issues, for every active player (body absent — the MCP tool
 * `issue_walkin_slips`, as before) or for `{ playerIds?, only?: "all" |
 * "selected" | "missing" }`: the 6-digit claim code (idempotent), a fresh
 * single-use walk-in link (`walkInUrl`), and a fresh access slip — an
 * 8-character code (`XXXX-XXXX`) and its link (`accessUrl`, the code in the
 * fragment). Every issue deletes the player's earlier link and slip: a
 * reprint deadens the old paper. `link.reachable` false: other devices cannot
 * open the link (offline, "allow other devices" off / no address).
 *
 * GET: which active players hold a valid slip (and the address its QR code
 * names, finding 87c), and whether links are reachable. DELETE `{ playerIds? }`: revokes those slips (absent: all).
 * One audit entry per issue / revoke, never a code.
 */
const MSG = { ns: "apiError", key: "invalidData" } as const;

async function activePlayers(tournamentId: string, ids?: readonly string[]) {
  return db.player.findMany({
    where: { tournamentId, active: true, ...(ids ? { id: { in: [...ids] } } : {}) },
    select: { id: true, name: true, club: true, claimCode: true, startingRank: true, teamMember: { select: { team: { select: { name: true } } } } },
    orderBy: { startingRank: "asc" },
  });
}

export const GET = route<Params>("GET /api/tournaments/[id]/walkin-slips", { ns: "apiError" }, async (_request, { id }) => {
  authed(await requireTournamentAccess(id));
  const slips = await validSlips(id);
  const printedFor = await slipsPrintedFor(id);
  const link = slipLinkBase();
  return NextResponse.json({
    link: link.reachable ? { reachable: true, base: link.base } : { reachable: false, reason: link.reason },
    // printedFor: the address the slip's QR code names (finding 87c), where recorded.
    slips: [...slips.entries()].map(([playerId, expiresAt]) => ({ playerId, expiresAt: expiresAt.toISOString(), printedFor: printedFor.get(playerId) ?? null })),
  });
});

export const POST = route<Params>("POST /api/tournaments/[id]/walkin-slips", { ns: "apiError" }, async (request, { id }) => {
  const tE = await getTranslations("apiError");
  const { session } = authed(await requireTournamentAccess(id));

  const tournament = await db.tournament.findUnique({
    where: { id },
    select: { id: true, name: true, publicSlug: true, dateFrom: true, dateTo: true, status: true },
  });
  if (!tournament) return NextResponse.json({ error: tE("notFound") }, { status: 404 });
  if (tournament.status === "COMPLETED") return NextResponse.json({ error: tE("slipTournamentFinished") }, { status: 409 });

  // Optional body: the MCP tool and older callers send none.
  const raw = await request.json().catch(() => null);
  const body = validate(issueSchema, raw ?? {}, MSG);
  const only = body.only ?? (body.playerIds ? "selected" : "all");
  const candidates = await activePlayers(id, only === "selected" ? body.playerIds ?? [] : undefined);
  const chosen = new Set(playersToIssue(candidates.map((p) => p.id), only, only === "missing" ? new Set((await validSlips(id)).keys()) : new Set()));
  const players = candidates.filter((p) => chosen.has(p.id));

  const link = slipLinkBase();
  const slug = tournament.publicSlug || tournament.id;
  const slips = [];
  for (const p of players) {
    let claimCode = p.claimCode;
    if (!claimCode) {
      // 6-digit numeric code (zero-padded)
      claimCode = String(crypto.randomInt(100000, 1000000));
      await db.player.update({ where: { id: p.id }, data: { claimCode } });
    }
    // The walk-in link first: it deletes every earlier WALK_IN_PORTAL row of
    // the player (link and slip); the slip after it keeps the new link.
    const { token } = await createWalkInToken(p.id, id);
    const [slip] = await issueSlips(tournament, [p.id], { keepWalkInLink: true });
    slips.push({
      playerId: p.id,
      name: p.name,
      club: p.club,
      team: p.teamMember?.team.name ?? null,
      startingRank: p.startingRank,
      claimCode,
      walkInUrl: `${link.base}/public/tournaments/${slug}/portal/access?t=${token}`,
      code: formatSlipCode(slip.code),
      accessUrl: `${link.base}${slipAccessPath(slug, slip.code)}`,
      expiresAt: slip.expiresAt.toISOString(),
    });
  }

  if (slips.length > 0) {
    await logAudit({
      tournamentId: id,
      actor: userActor(session),
      type: "ACCESS_SLIP_ISSUED",
      entity: { type: "tournament", id },
      // linkBase: the address the QR codes name (finding 87c: the page says when it is no longer this server's).
      meta: { count: slips.length, playerIds: slips.map((s) => s.playerId), selection: only, expiresAt: slips[0].expiresAt, linkBase: link.base },
    });
  }

  return NextResponse.json(
    {
      tournament: { id: tournament.id, name: tournament.name, slug },
      link: link.reachable ? { reachable: true, base: link.base } : { reachable: false, reason: link.reason },
      slips,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
});

export const DELETE = route<Params>("DELETE /api/tournaments/[id]/walkin-slips", { ns: "apiError" }, async (request, { id }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const raw = await request.json().catch(() => null);
  const body = validate(revokeSchema, raw ?? {}, MSG);
  const revoked = await revokeSlips(id, body.playerIds);
  if (revoked.length > 0) {
    await logAudit({
      tournamentId: id,
      actor: userActor(session),
      type: "ACCESS_SLIP_REVOKED",
      entity: { type: "tournament", id },
      meta: { count: revoked.length, playerIds: revoked, all: body.playerIds === undefined },
    });
  }
  return NextResponse.json({ revoked: revoked.length });
});
