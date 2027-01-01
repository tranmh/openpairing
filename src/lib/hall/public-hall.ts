/** The hall plan with who sits where in the current round. */
import { db } from "@/lib/db";
import { readLayout, type HallLayout } from "./plan";
import { expectedTableCount, loadHallRound } from "./tables";

export interface HallView {
  layout: HallLayout;
  round: number | null;
  tables: { number: number; section: string | null; white: { id: string; name: string }; black: { id: string; name: string } }[];
}

export async function loadHallView(tournamentId: string, publicView: boolean): Promise<HallView> {
  const [plan, round] = await Promise.all([db.hallPlan.findUnique({ where: { tournamentId } }), loadHallRound(tournamentId, undefined, publicView)]);
  return {
    layout: readLayout(plan?.layout),
    round: round?.round ?? null,
    tables: (round?.tables ?? []).map((t) => ({ number: t.number, section: t.section, white: { id: t.white.id, name: t.white.name }, black: { id: t.black.id, name: t.black.name } })),
  };
}

/** The boards that need a table: the current round's, before the first one as many as all entrants fill. */
export async function neededBoards(tournamentId: string, view: Pick<HallView, "round" | "tables">): Promise<number[]> {
  if (view.round !== null) return view.tables.map((t) => t.number);
  return Array.from({ length: await expectedTableCount(tournamentId) }, (_, i) => i + 1);
}

export const hasHallPlan = async (tournamentId: string): Promise<boolean> => readLayout((await db.hallPlan.findUnique({ where: { tournamentId } }))?.layout).rooms.length > 0;
