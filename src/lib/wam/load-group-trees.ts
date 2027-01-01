/**
 * The trees of a WAM whose groups play a knockout each: read by the public
 * pages, the reports, the kiosk and the group sheets. Before the first round
 * the pairings it will have (by rating, as the generator seeds). Reads `db`.
 */
import { db } from "@/lib/db";
import { seedPlayers, toKoSeedingPlayers } from "@/lib/knockout/seeding";
import { loadMatchRounds } from "@/lib/knockout/load-public-bracket";
import { getPlayerRating } from "@/lib/pairing/converter";
import { groupWamPlayers } from "./group-order";
import { expectedGroupRound, groupTrees, type GroupTree } from "./group-bracket";

export interface GroupTreesData {
  trees: (GroupTree & { players: { id: string; name: string; rating: number }[] })[];
  /** No round paired yet: the trees show the coming first round. */
  provisional: boolean;
}

export async function loadGroupTrees(tournamentId: string): Promise<GroupTreesData> {
  const [tournament, players, rounds] = await Promise.all([
    db.tournament.findUniqueOrThrow({
      where: { id: tournamentId },
      select: { koThirdPlaceMatch: true, koPlayAllGames: true, sortingDisplay: true, unratedHandling: true, unratedDefaultRating: true },
    }),
    db.player.findMany({
      where: { tournamentId, group: { not: null } },
      orderBy: [{ startingRank: "asc" }, { id: "asc" }],
      select: { id: true, name: true, group: true, active: true, startingRank: true, ratingNational: true, ratingInternational: true, ratingNationalAtStart: true, ratingInternationalAtStart: true },
    }),
    loadMatchRounds({ tournamentId, stage: { pairingSystem: "WAM" }, status: { not: "PENDING" } }, false),
  ]);
  const provisional = rounds.length === 0;
  const field = provisional ? players.filter((p) => p.active) : players;
  const groups = groupWamPlayers(field).map(({ label, members }) => ({ label, playerIds: members.map((m) => m.id) }));
  const byId = new Map(field.map((p) => [p.id, p]));
  const seeds = seedPlayers(toKoSeedingPlayers(field, tournament.sortingDisplay, tournament), "BY_RATING").map((s) => s.playerId);
  const withPlayers = (trees: GroupTree[]) =>
    trees.map((tree, i) => ({
      ...tree,
      players: seeds
        .filter((id) => groups[i].playerIds.includes(id))
        .map((id) => byId.get(id)!)
        .map((p) => ({ id: p.id, name: p.name, rating: getPlayerRating(p.ratingNational, p.ratingInternational, tournament.sortingDisplay) })),
    }));
  if (!provisional) return { trees: withPlayers(groupTrees(rounds, groups, tournament)), provisional };
  const first = expectedGroupRound(groups.map((g) => ({ players: seeds.filter((id) => g.playerIds.includes(id)).map((id) => byId.get(id)!) })));
  return { trees: withPlayers(groupTrees(groups.length > 0 ? [first] : [], groups, tournament)), provisional };
}
