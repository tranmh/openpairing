"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GameViewer } from "@/components/public/game-viewer";
import { apiFetch } from "@/lib/client/api-fetch";
import type { ArbiterSheet } from "@/lib/score-sheets/store";

/** The arbiter's list: what is confirmed, where a sheet and the result differ, the photos. */
export function ArbiterSheets({ tournamentId, initial }: { tournamentId: string; initial: ArbiterSheet[] }) {
  const t = useTranslations("scoreSheet");
  const tc = useTranslations("common");
  const [sheets, setSheets] = useState(initial);
  const [photo, setPhoto] = useState<{ sheet: string; id: string } | null>(null);
  const [game, setGame] = useState<ArbiterSheet | null>(null);
  const url = (id: string) => `/api/tournaments/${tournamentId}/score-sheets/photos/${id}`;
  const remove = async () => {
    if (!photo || !window.confirm(t("deletePhotoAsk"))) return;
    const r = await apiFetch(url(photo.id), { method: "DELETE" }).catch(() => null);
    if (!r?.ok) return void toast.error((r && !r.ok && r.error) || tc("actionFailed"));
    setSheets((all) => all.map((s) => (s.id === photo.sheet ? { ...s, photos: s.photos.filter((p) => p !== photo.id) } : s)));
    setPhoto(null);
  };
  if (sheets.length === 0) return <p>{t("arbiterNone")}</p>;
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="bg-table" data-testid="arbiter-sheets">
        <thead><tr><th>{tc("round")}</th><th>{t("gameColumn")}</th><th>{t("from")}</th><th>{t("status")}</th><th>{t("photos")}</th></tr></thead>
        <tbody>
          {sheets.map((s) => (
            <tr key={s.id}>
              <td>{s.round}{s.game ? `.${s.game.board}` : ""}{s.game?.no ? ` (${s.game.no})` : ""}</td>
              <td>
                {s.game ? `${s.game.white} – ${s.game.black}` : t("gameGone")}
                {s.pgn && <><br /><button type="button" className="underline" onClick={() => setGame(s)}>{t("replay")}</button></>}
              </td>
              <td>{s.player ?? "–"}</td>
              <td>
                {s.published ? t("isPublic") : t("draft", { count: s.moves })}
                {s.differs && <><br /><strong>⚠ {t("differs", { sheet: s.resultTag!, official: s.game!.official! })}</strong></>}
              </td>
              <td>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {s.photos.length === 0 && "–"}
                  {s.photos.map((id, i) => <button key={id} type="button" className="bg-btn ghost sm" onClick={() => setPhoto({ sheet: s.id, id })}>{t("page", { number: i + 1 })}</button>)}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Dialog open={photo !== null} onOpenChange={(open) => !open && setPhoto(null)}>
        {photo && (
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader><DialogTitle>{t("photos")}</DialogTitle></DialogHeader>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <div style={{ overflow: "auto", maxHeight: "65vh" }}><img src={url(photo.id)} alt={t("photos")} style={{ width: "100%" }} /></div>
            <div><button type="button" className="bg-btn danger sm" onClick={() => void remove()}>{t("deletePhoto")}</button></div>
          </DialogContent>
        )}
      </Dialog>
      <Dialog open={game !== null} onOpenChange={(open) => !open && setGame(null)}>
        {game?.pgn && game.game && (
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader><DialogTitle>{game.game.white} – {game.game.black}</DialogTitle></DialogHeader>
            <GameViewer pgn={game.pgn} whiteName={game.game.white} blackName={game.game.black} resultTag={game.resultTag ?? game.game.official} status="FINISHED" whiteClockSec={null} blackClockSec={null} />
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
