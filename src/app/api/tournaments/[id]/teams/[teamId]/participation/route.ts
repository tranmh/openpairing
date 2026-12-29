import { requireTournamentAccess } from "@/lib/auth-helpers";
import { userActor } from "@/lib/audit";
import { authed, parseBody, route } from "@/lib/api/route";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";
import { requireFactsDivision } from "@/lib/league/match-facts-route";
import { writeParticipation } from "@/lib/league/participation-route";
import { participationSchema } from "@/lib/validations/lineup";

type Params = { id: string; teamId: string };

/**
 * A team's participation confirmation for the season
 * (docs/plans/team-leagues.md, Phase 4): `confirmed: true` stamps it now,
 * `false` clears it. Explained blocks the director accepts: after the
 * season's participation deadline PARTICIPATION_AFTER_DEADLINE; in a lineup
 * division a team list with fewer regulars than required
 * SQUAD_TOO_FEW_REGULARS (SVW WTO § 12 (1) Satz 2; `writeParticipation`). A
 * division of a league season only (400 `participationNoSeason`). Audit
 * TEAM_UPDATED. The team's officials confirm through
 * `PUT /api/league/teams/[teamId]/participation`.
 */
export const PUT = route<Params>("PUT /api/tournaments/[id]/teams/[teamId]/participation", { ns: "common" }, async (request, { id, teamId }) => {
  const { session } = authed(await requireTournamentAccess(id));
  await requireFactsDivision(id);
  const body = await parseBody(request, participationSchema, { ns: "common", key: "validationFailed" });
  const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });
  return writeParticipation({ tournamentId: id, teamId, confirmed: body.confirmed, acks, via: "director", actor: userActor(session) });
});
