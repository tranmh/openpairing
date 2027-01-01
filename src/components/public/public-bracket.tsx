import { BracketTree } from "@/components/knockout/bracket-tree";
import { anonymousBracket, type BracketView } from "@/lib/knockout/match-view";

/**
 * The public bracket, to look at only: the same tree as the arbiter's, the
 * rounds to show or hide and the sides to change over for this browser alone.
 * No id of a game reaches the visitor's browser; `players`: the names open
 * the players' statistics.
 */
export function PublicBracket({ bracket, tournamentId, players = false }: { bracket: BracketView; tournamentId: string; players?: boolean }) {
  return <BracketTree bracket={anonymousBracket(bracket, players)} tournamentId={tournamentId} players={players} />;
}
