"use client";

import type { HallView } from "@/lib/hall/public-hall";
import { MyRoundCards, useMyRound } from "@/components/player-reports/my-round";
import { HallFinder } from "./hall-finder";

/** The public hall plan: a player's own table is marked, and moves with every new round. */
export function PublicHall({ slugOrId, initial }: { slugOrId: string; initial: HallView }) {
  const mine = useMyRound(slugOrId);
  const own = (mine.data?.players ?? []).flatMap((p) => (p.game?.table ? [p.game.table] : []));
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <MyRoundCards {...mine} slugOrId={slugOrId} />
      <HallFinder url={`/api/public/tournaments/${slugOrId}/hall`} initial={initial} own={own} />
    </div>
  );
}
