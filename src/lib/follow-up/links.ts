/** The tournaments linked as stages of one event: for the bar that joins them. */
import { db } from "@/lib/db";

export interface StageLink {
  id: string;
  name: string;
  slug: string | null;
  /** 0: the first stage; its followers 1, … */
  depth: number;
  published: boolean;
}

/** "Summer Open – Final A" in the bar of "Summer Open": "Final A". */
export function shortStageName(name: string, firstName: string): string {
  const prefix = `${firstName} – `;
  return name.startsWith(prefix) && name.length > prefix.length ? name.slice(prefix.length) : name;
}

const SELECT = { id: true, name: true, publicSlug: true, visibility: true } as const;

/** The first stage and everything after it, in play order. Empty without links. `publicOnly`: published ones. */
export async function loadStageLinks(tournamentId: string, publicOnly = false): Promise<StageLink[]> {
  let first = tournamentId;
  for (let i = 0; i < 20; i++) {
    const before = await db.tournamentFollowUp.findUnique({ where: { targetId: first }, select: { sourceId: true } });
    if (!before) break;
    first = before.sourceId;
  }
  const followers = async (ids: string[]) =>
    db.tournamentFollowUp.findMany({ where: { sourceId: { in: ids } }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { target: { select: SELECT } } });
  const levels = [await followers([first])];
  if (levels[0].length === 0) return [];
  while (levels[levels.length - 1].length > 0 && levels.length < 20) levels.push(await followers(levels[levels.length - 1].map((l) => l.target.id)));
  const start = await db.tournament.findUniqueOrThrow({ where: { id: first }, select: SELECT });
  return [{ row: start, depth: 0 }, ...levels.flatMap((level, i) => level.map((l) => ({ row: l.target, depth: i + 1 })))]
    .filter(({ row }) => !publicOnly || row.visibility === "PUBLISHED")
    .map(({ row, depth }) => ({ id: row.id, name: depth === 0 ? row.name : shortStageName(row.name, start.name), slug: row.publicSlug, depth, published: row.visibility === "PUBLISHED" }));
}
