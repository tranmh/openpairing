import { authed, parseBody, route } from "@/lib/api/route";
import { participationActor, writeParticipation } from "@/lib/league/participation-route";
import { participationSchema } from "@/lib/validations/lineup";

type Params = { teamId: string };

/**
 * The participation confirmation by the team's own side (league WTO port,
 * phase 3; docs/plans/team-leagues.md, Phase 4): a CAPTAIN or DEPUTY of the
 * team, or an admin of its club while the director delegated the team
 * (`teamOfficialsManager`); the division's director passes too (as on his
 * own route). `confirmed: true` stamps it, `false` clears it. After the
 * season's participation deadline, or with fewer regulars on the team's list
 * than its division requires (SVW WTO § 12 (1) Satz 2), an official is
 * refused (409, the block's text; only the director accepts it). A grant that
 * ended (withdrawn team, completed division, season over) or a checked-out
 * division refuses as every official write does.
 */
export const PUT = route<Params>("PUT /api/league/teams/[teamId]/participation", { ns: "common" }, async (request, { teamId }) => {
  const { via, tournamentId, actor } = authed(await participationActor(teamId));
  const body = await parseBody(request, participationSchema, { ns: "common", key: "validationFailed" });
  return writeParticipation({ tournamentId, teamId, confirmed: body.confirmed, acks: new Set(), via, actor });
});
