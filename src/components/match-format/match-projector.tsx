import { ProjectorClock } from "@/components/hall/projector-clock";
import { PageRefresher } from "@/components/public/page-refresher";
import type { PublicMatch } from "@/lib/knockout/load-public-bracket";
import { PublicMatchView } from "./public-match";

/** The hall's projector view of a 1-against-1 match: the score filling the screen, current by itself. */
export function MatchProjector({ name, match, clockUrl }: { name: string; match: PublicMatch; clockUrl: string }) {
  return (
    <div className="match-projector" data-testid="match-projector">
      <PageRefresher />
      <header>
        <h1>{name}</h1>
        <ProjectorClock url={clockUrl} />
      </header>
      <PublicMatchView match={match} />
    </div>
  );
}
