/**
 * The shared steps of the match-facts and postponement routes
 * (docs/plans/team-leagues.md, Phase 3): the division as they read it, the
 * refusal of a tournament that is not a team tournament, the blocks a
 * request answers or accepts, and the audit of accepted blocks.
 *
 * Match facts apply to the three team types (`isTeamSystem`): an individual
 * tournament has no team match, so these routes answer 400
 * `leagueApi.notATeamTournament` for SWISS, ROUND_ROBIN, WAM and KNOCKOUT.
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isTeamSystem } from "@/lib/tournament-types";
import { blocked, exit } from "@/lib/api/route";
import { acknowledgedBlocks, pickBlockToAnswer } from "@/lib/blocks/acks";
import type { BlockInstance } from "@/lib/blocks/response";
import { logAudit, type userActor } from "@/lib/audit";
import { postponementRulesOf, type PostponementRules } from "./postponement";
import { resolveDivisionLineupValues } from "./lineup-rules";
import { inLeagueSeason, SEASON_FACT_SELECT } from "./season-fact";

export interface FactsDivision {
  id: string;
  type: string;
  rules: PostponementRules;
  /** A division of a league season (league WTO port, phase 7: § 14 (6) and the postponement mails). */
  inLeague: boolean;
}

/** The division, or the route's 404 / 400 (not a team tournament). */
export async function requireFactsDivision(id: string): Promise<FactsDivision> {
  const t = await db.tournament.findUnique({
    where: { id },
    select: { id: true, type: true, postponeOnlyEarlier: true, postponeNoticeDays: true, leagueLineupRules: true, ...SEASON_FACT_SELECT },
  });
  const tL = await getTranslations("leagueApi");
  if (!t) exit(NextResponse.json({ error: tL("tournamentNotFound") }, { status: 404 }));
  if (!isTeamSystem(t!.type)) exit(NextResponse.json({ error: tL("notATeamTournament") }, { status: 400 }));
  // League WTO port, phase 7: § 14 (6) in a division of a league season (the lineup values, WTO default on).
  const inLeague = inLeagueSeason(t);
  const wto = inLeague ? resolveDivisionLineupValues(t!.leagueLineupRules) : null;
  return { id: t!.id, type: t!.type, rules: postponementRulesOf(t!, wto), inLeague };
}

/** A 400 with a `leagueApi` message (a request naming something outside the division). */
export async function leagueRefusal(key: string): Promise<never> {
  const tL = await getTranslations("leagueApi");
  return exit(NextResponse.json({ error: tL(key) }, { status: 400 }));
}

/** A 404 with a `leagueApi` message. */
export async function leagueNotFound(key: string): Promise<never> {
  const tL = await getTranslations("leagueApi");
  return exit(NextResponse.json({ error: tL(key) }, { status: 404 }));
}

/**
 * The blocks of a request: an unaccepted one answers the explained 409
 * (`blocked`, throws: inside a transaction it rolls back); otherwise the
 * accepted class-i blocks are returned for the audit.
 */
export function answerBlocks(blocks: readonly BlockInstance[], acks: ReadonlySet<string>, tournamentId: string): BlockInstance[] {
  const answer = pickBlockToAnswer(blocks, acks);
  if (answer) blocked(answer, tournamentId);
  return acknowledgedBlocks(blocks, acks);
}

/** One BLOCK_OVERRIDDEN entry per accepted block. */
export async function auditAcceptedBlocks(
  tx: Prisma.TransactionClient,
  input: {
    tournamentId: string;
    actor: ReturnType<typeof userActor>;
    accepted: readonly BlockInstance[];
    action: string;
    teamPairingId: string;
  },
): Promise<void> {
  for (const block of input.accepted) {
    await logAudit(
      {
        tournamentId: input.tournamentId,
        actor: input.actor,
        type: "BLOCK_OVERRIDDEN",
        entity: { type: "teamPairing", id: input.teamPairingId },
        meta: { block: block.code, action: input.action, ...(block.params ?? {}) },
      },
      tx,
    );
  }
}
