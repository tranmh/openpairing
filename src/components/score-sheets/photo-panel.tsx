"use client";

import { useState, type ChangeEvent } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { OwnSheet } from "@/lib/score-sheets/store";
import { photoUrl, removePhoto, sendPhoto } from "./sheet-api";

/** The pages of the score sheet: take or choose, look at closely, delete. */
export function PhotoPanel({ slugOrId, own, onChanged }: { slugOrId: string; own: OwnSheet; onChanged: (sheet: OwnSheet) => void }) {
  const t = useTranslations("scoreSheet");
  const tc = useTranslations("common");
  const photos = own.sheet?.photos ?? [];
  const [page, setPage] = useState(0);
  const [large, setLarge] = useState(false);
  const [busy, setBusy] = useState(false);
  const shown = photos[Math.min(page, photos.length - 1)];

  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    setBusy(true);
    for (const file of files) {
      const r = await sendPhoto(slugOrId, own.game.id, { playerId: own.playerId, gameNo: own.game.no }, file).catch(() => null);
      if (!r?.ok) {
        toast.error((r && !r.ok && r.error) || tc("actionFailed"));
        break;
      }
      onChanged(r.data);
      setPage((r.data.sheet?.photos.length ?? 1) - 1);
    }
    setBusy(false);
  };
  const remove = async () => {
    if (!shown || !window.confirm(t("deletePhotoAsk"))) return;
    setBusy(true);
    const r = await removePhoto(slugOrId, shown).catch(() => null);
    setBusy(false);
    if (!r?.ok) return void toast.error((r && !r.ok && r.error) || tc("actionFailed"));
    onChanged({ ...own, sheet: own.sheet && { ...own.sheet, photos: photos.filter((p) => p !== shown) } });
    setPage(0);
  };

  const picker = (label: string, camera: boolean) => (
    <label className="bg-btn ghost sm" style={{ position: "relative", cursor: "pointer", opacity: busy ? 0.6 : 1 }}>
      {label}
      <input type="file" accept="image/*" multiple={!camera} capture={camera ? "environment" : undefined} disabled={busy} onChange={(e) => void upload(e)} style={{ position: "absolute", inset: 0, width: "100%", opacity: 0, cursor: "pointer" }} data-testid={camera ? "sheet-camera" : "sheet-upload"} />
    </label>
  );
  return (
    <div className="grid grid-cols-1 gap-2">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {picker(t("takePhoto"), true)}
        {picker(t("upload"), false)}
      </div>
      {shown ? (
        <>
          <div style={{ overflow: "auto", maxHeight: 520, border: "1px solid var(--bg-rule)" }} tabIndex={0} role="group" aria-label={t("photo", { number: Math.min(page, photos.length - 1) + 1, count: photos.length })}>
            {/* A private file of this visitor: no image optimizer, no shared cache. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photoUrl(slugOrId, shown)} alt={t("photo", { number: Math.min(page, photos.length - 1) + 1, count: photos.length })} style={{ width: large ? "220%" : "100%", maxWidth: "none", display: "block" }} />
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {photos.length > 1 && photos.map((id, i) => <button key={id} type="button" className={`bg-btn sm ${id === shown ? "" : "ghost"}`} aria-pressed={id === shown} onClick={() => setPage(i)}>{t("page", { number: i + 1 })}</button>)}
            <button type="button" className="bg-btn ghost sm" aria-pressed={large} onClick={() => setLarge(!large)}>{t(large ? "smaller" : "larger")}</button>
            <button type="button" className="bg-btn ghost sm" disabled={busy} onClick={() => void remove()}>{t("deletePhoto")}</button>
          </div>
        </>
      ) : (
        <p style={{ margin: 0, fontSize: "0.8125rem" }}>{t("noPhoto")}</p>
      )}
      <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{t("photoPrivate")}</p>
    </div>
  );
}
