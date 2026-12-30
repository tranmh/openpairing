import { BracketTree } from "@/components/knockout/bracket-tree";
import { anonymousBracket, type BracketView } from "@/lib/knockout/match-view";

/**
 * The public bracket, to look at only: the same tree as the arbiter's, the
 * rounds to show or hide and the sides to change over for this browser alone.
 * No id of a player or game reaches the visitor's browser.
 */
export function PublicBracket({ bracket, tournamentId }: { bracket: BracketView; tournamentId: string }) {
  return <BracketTree bracket={anonymousBracket(bracket)} tournamentId={tournamentId} />;
}
