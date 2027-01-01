"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { OwnSheet } from "@/lib/score-sheets/store";
import { SheetEditor } from "./sheet-editor";

const keyOf = (s: OwnSheet) => `${s.playerId}|${s.game.id}|${s.game.no}`;

/** The visitor's games to choose from, and the chosen one. */
export function OwnSheets({ slugOrId, initial, reader }: { slugOrId: string; initial: OwnSheet[]; reader: boolean }) {
  const t = useTranslations("scoreSheet");
  const [sheets, setSheets] = useState(initial);
  const [chosen, setChosen] = useState(keyOf(initial[0]));
  const own = sheets.find((s) => keyOf(s) === chosen) ?? sheets[0];
  return (
    <div className="grid grid-cols-1 gap-5">
      <label className="bg-field" style={{ maxWidth: 560 }}>
        <span className="bg-label">{t("game")}</span>
        <select className="bg-select" value={chosen} onChange={(e) => setChosen(e.target.value)} data-testid="sheet-game">
          {sheets.map((s) => (
            <option key={keyOf(s)} value={keyOf(s)}>
              {t("round", { round: s.game.round })}{s.game.several ? ` (${s.game.no})` : ""}: {s.game.white.name} – {s.game.black.name}{s.game.official ? ` ${s.game.official}` : ""}{s.sheet?.published ? ` · ${t("isPublic")}` : ""}
            </option>
          ))}
        </select>
      </label>
      <SheetEditor key={chosen} slugOrId={slugOrId} own={own} reader={reader} onSaved={(saved) => setSheets((all) => all.map((s) => (keyOf(s) === keyOf(saved) ? saved : s)))} />
    </div>
  );
}
