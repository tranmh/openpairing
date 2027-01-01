"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { HallLayout } from "@/lib/hall/plan";
import type { HallView } from "@/lib/hall/public-hall";
import { PlayerReports, ReportMarks, ReportPanel, useOpenReports } from "@/components/player-reports/reports";
import { HallEditor } from "./hall-editor";
import { HallFinder } from "./hall-finder";

/** The arbiter's hall: the plan with the players' reports at their tables, and the drawing board. */
export function HallPage(props: { tournamentId: string; initial: HallView; needed: number[]; templates: { id: string; name: string; layout: HallLayout }[] }) {
  return (
    <PlayerReports tournamentId={props.tournamentId}>
      <Body {...props} />
    </PlayerReports>
  );
}

function Body({ tournamentId, initial, needed, templates }: Parameters<typeof HallPage>[0]) {
  const t = useTranslations("hallPlan");
  const [view, setView] = useState(initial);
  const [editing, setEditing] = useState(initial.layout.rooms.length === 0);
  const reported = new Set(useOpenReports().map((r) => r.player.id));
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <ReportPanel />
      <div>
        <button type="button" className="bg-btn ghost sm" onClick={() => setEditing(!editing)} disabled={editing && view.layout.rooms.length === 0} data-testid="hall-mode">
          {t(editing ? "show" : "edit")}
        </button>
      </div>
      {/* Hidden, not removed: what is drawn and not saved stays. */}
      <div hidden={!editing}>
        <HallEditor tournamentId={tournamentId} initial={initial.layout} needed={needed} templates={templates} onSaved={(layout) => setView({ ...view, layout })} />
      </div>
      {!editing && (
        <HallFinder
          url={`/api/tournaments/${tournamentId}/hall`}
          initial={view}
          reported={reported}
          about={(ids) => ids.map((id) => <ReportMarks key={id} playerId={id} />)}
        />
      )}
    </div>
  );
}
