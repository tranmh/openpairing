/** The stages of one tournament: for the tabs that join them (docs/plans/one-tournament-stages-weights-profile.md). */
import { cache } from "react";
import { db } from "@/lib/db";
import { firstStageOf, stageSlug } from "@/lib/main-tournament/address";

export interface StageLink {
  id: string;
  /** The stage's own name; the first stage carries the tournament's. */
  name: string;
  /** The stage's own public address; null: it has none. */
  slug: string | null;
  /** 1: the first stage. */
  number: number;
  /** 0: the first stage; its followers 1, … */
  depth: number;
  published: boolean;
  status: string;
  /** A round is paired. */
  started: boolean;
}

/** "Summer Open – Final A" in the bar of "Summer Open": "Final A". */
export function shortStageName(name: string, firstName: string): string {
  const prefix = `${firstName} – `;
  return name.startsWith(prefix) && name.length > prefix.length ? name.slice(prefix.length) : name;
}

const SELECT = { id: true, name: true, publicSlug: true, visibility: true, status: true, _count: { select: { roundsList: { where: { status: { not: "PENDING" as const } } } } } } as const;

/** The link of a further stage to its main tournament; null for a tournament of its own. Once per request. */
export const loadMainOf = cache((tournamentId: string) =>
  db.tournamentFollowUp.findUnique({
    where: { targetId: tournamentId },
    select: { mainId: true, number: true, sourceId: true, main: { select: { id: true, name: true, publicSlug: true } } },
  }),
);

/** The tournament itself, or the main one of a further stage. */
export const mainIdOf = async (tournamentId: string) => (await loadMainOf(tournamentId))?.mainId ?? tournamentId;

/** The first stage and everything after it, in play order. Empty without links. `publicOnly`: published ones. */
export const loadStageLinks = cache(async (tournamentId: string, publicOnly = false): Promise<StageLink[]> => {
  const mainId = await mainIdOf(tournamentId);
  const links = await db.tournamentFollowUp.findMany({
    where: { mainId },
    orderBy: [{ position: "asc" }, { id: "asc" }],
    select: { sourceId: true, number: true, target: { select: SELECT } },
  });
  if (links.length === 0) return [];
  const main = await db.tournament.findUniqueOrThrow({ where: { id: mainId }, select: SELECT });
  const row = (t: typeof main, number: number, depth: number): StageLink => ({
    id: t.id,
    name: depth === 0 ? t.name : shortStageName(t.name, main.name),
    slug: depth === 0 ? (t.publicSlug && stageSlug(t.publicSlug, 1)) : t.publicSlug,
    number,
    depth,
    published: t.visibility === "PUBLISHED",
    status: t.status,
    started: t._count.roundsList > 0,
  });
  const ordered = [row(main, 1, 0)];
  for (let depth = 1, level = [mainId]; level.length > 0; depth++) {
    const next = links.filter((l) => level.includes(l.sourceId));
    ordered.push(...next.map((l) => row(l.target, l.number, depth)));
    level = next.map((l) => l.target.id);
  }
  return ordered.filter((l) => !publicOnly || l.published);
});

/** The stages that take their entrants from this one, directly or not; the last ones first. */
export async function stagesAfter(tournamentId: string): Promise<string[]> {
  const links = await db.tournamentFollowUp.findMany({ where: { mainId: await mainIdOf(tournamentId) }, select: { sourceId: true, targetId: true } });
  const out: string[] = [];
  for (let level = [tournamentId]; level.length > 0; ) {
    level = links.filter((l) => level.includes(l.sourceId)).map((l) => l.targetId);
    out.unshift(...level);
  }
  return out;
}

/** The address of a stage's public page. */
export const publicStagePath = (link: Pick<StageLink, "id" | "slug" | "depth">) => `/public/tournaments/${link.slug ?? (link.depth === 0 ? stageSlug(link.id, 1) : link.id)}`;

/** Asked for the tournament itself, not for its first stage: the page may open the stage being played. */
export const isWholeAddress = (slugOrId: string) => firstStageOf(slugOrId) === null;
