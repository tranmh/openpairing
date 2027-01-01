"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { PlayBoard } from "@/components/online/play-board";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { deriveBoardView } from "@/lib/online/board-view";
import { applyMove } from "@/lib/online/rules";
import type { OnlineGameView } from "@/lib/online/types";
import { boardResult, checkSheet, detectLetters, inLetters, LETTERS, RESULT_TAGS, splitMoves, type EntryState, type Letters, type ResultTag, type SheetEntry } from "@/lib/score-sheets/notation";
import type { OwnSheet } from "@/lib/score-sheets/store";
import { PhotoPanel } from "./photo-panel";
import { readPhotos, saveSheet } from "./sheet-api";

/** The sign in front of a move that is not settled: never the colour alone. */
const SIGN: Record<EntryState, string> = { ok: "", unsure: "? ", illegal: "✕ ", unreadable: "✕ ", waiting: "… " };
const AUTOSAVE_MS = 1_200;

interface Draft {
  letters: Letters;
  entries: SheetEntry[];
  resultTag: ResultTag | null;
}

/** One game: photos, board and moves side by side; public once the player confirms it. */
export function SheetEditor({ slugOrId, own, reader, onSaved }: { slugOrId: string; own: OwnSheet; reader: boolean; onSaved: (sheet: OwnSheet) => void }) {
  const t = useTranslations("scoreSheet");
  const tc = useTranslations("common");
  const { game, playerId } = own;
  const [draft, setDraft] = useState<Draft>({ letters: own.sheet?.letters ?? "de", entries: own.sheet?.entries ?? [], resultTag: own.sheet?.resultTag ?? null });
  const [cursor, setCursor] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [typed, setTyped] = useState("");
  const [state, setState] = useState<"saved" | "saving" | "failed">("saved");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const published = own.sheet?.published ?? false;
  const startFen = game.startFen;
  const checked = useMemo(() => (startFen ? checkSheet(startFen, draft.entries, draft.letters) : null), [startFen, draft.entries, draft.letters]);

  // One request after the other: a late autosave must not take back a confirmation.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const store = (next: Draft, publish: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setState("saving");
    const run = queue.current.then(async () => {
      const r = await saveSheet(slugOrId, game.id, { playerId, gameNo: game.no, ...next, publish }).catch(() => null);
      setState(r?.ok ? "saved" : "failed");
      if (r?.ok) onSaved(r.data);
      else toast.error((r && !r.ok && r.error) || tc("actionFailed"));
      return r?.ok === true;
    });
    queue.current = run;
    return run;
  };
  const latest = useRef<{ draft: Draft; store: typeof store }>({ draft, store });
  useEffect(() => {
    latest.current = { draft, store };
  });
  // Left before the timer ran out: saved now.
  useEffect(() => {
    const now = () => { if (timer.current) void latest.current.store(latest.current.draft, false); };
    window.addEventListener("pagehide", now);
    return () => {
      window.removeEventListener("pagehide", now);
      now();
    };
  }, []);

  const change = (part: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...part }));
    setState("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void latest.current.store(latest.current.draft, false), AUTOSAVE_MS);
  };

  const moves = checked?.moves ?? [];
  const at = Math.min(cursor ?? moves.length, moves.length);
  const played = moves.slice(0, at).map((m) => m.uci);
  const toMove = startFen?.split(/\s+/)[1] === "b" ? (at % 2 === 0 ? "BLACK" : "WHITE") : at % 2 === 0 ? "WHITE" : "BLACK";
  const view = startFen ? deriveBoardView({ startFen, moves: played, status: "ACTIVE", chess960: false } as unknown as OnlineGameView, published ? null : toMove) : null;

  /** After a change the first open move comes up, else the end. */
  const settle = (entries: SheetEntry[], from: number) => {
    change({ entries });
    const next = startFen ? checkSheet(startFen, entries, draft.letters).entries.findIndex((e) => e.state !== "ok") : -1;
    setSelected(next === -1 ? null : next);
    setCursor(next === -1 ? (from + 1 < entries.length ? from + 1 : null) : next);
  };
  const put = (index: number, san: string, text = draft.entries[index]?.text) => {
    const entries = [...draft.entries];
    entries[index] = { text: text ?? inLetters(san, draft.letters), san };
    settle(entries, index);
  };
  const onBoard = (uci: string) => {
    const move = applyMove(startFen!, played, uci);
    if (move.ok) put(at, move.san, draft.entries[at] && checked?.entries[at]?.state !== "ok" ? draft.entries[at].text : inLetters(move.san, draft.letters));
  };
  const select = (index: number) => {
    const open = checked?.entries[index]?.san == null;
    setSelected(index);
    setCursor(Math.min(open ? index : index + 1, moves.length));
  };
  const add = () => {
    const { moves: texts, result } = splitMoves(typed);
    if (texts.length === 0) return;
    const letters = draft.entries.length === 0 ? detectLetters(texts, draft.letters) : draft.letters;
    const entries = [...draft.entries, ...texts.map((text) => ({ text, san: null }))];
    change({ entries, letters, ...(result ? { resultTag: result } : {}) });
    setTyped("");
    const next = startFen ? checkSheet(startFen, entries, letters).entries.findIndex((e) => e.state !== "ok") : -1;
    setSelected(next === -1 ? null : next);
    setCursor(next === -1 ? null : next);
  };
  const read = async () => {
    if (draft.entries.length > 0 && !window.confirm(t("readReplace"))) return;
    setBusy(true);
    const r = await readPhotos(slugOrId, game.id, { playerId, gameNo: game.no }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return void toast.error((r && !r.ok && r.error) || tc("actionFailed"));
    change({ entries: r.data.entries, letters: r.data.letters, ...(r.data.result ? { resultTag: r.data.result } : {}) });
    setSelected(null);
    setCursor(null);
  };
  const publish = async (yes: boolean) => {
    setBusy(true);
    const ok = await store(draft, yes);
    setBusy(false);
    setConfirming(false);
    if (ok) toast.success(t(yes ? "publishedNow" : "takenBack"));
  };

  const onTheBoard = checked && startFen ? boardResult(startFen, checked) : null;
  const result = draft.resultTag ?? game.official;
  const warnings = [
    ...(game.official && draft.resultTag && draft.resultTag !== game.official ? [t("differs", { sheet: draft.resultTag, official: game.official })] : []),
    ...(onTheBoard && result && onTheBoard !== result ? [t("boardDiffers", { board: onTheBoard, sheet: result })] : []),
  ];
  const openMoves = checked ? checked.entries.filter((e) => e.state !== "ok").length : 0;
  const current = selected !== null ? draft.entries[selected] : undefined;
  const currentCheck = selected !== null ? checked?.entries[selected] : undefined;
  const firstBlack = startFen?.split(/\s+/)[1] === "b";
  const numberOf = (i: number) => `${Math.floor((i + (firstBlack ? 1 : 0)) / 2) + 1}${(i + (firstBlack ? 1 : 0)) % 2 === 0 ? "." : "…"}`;

  return (
    <div className="grid grid-cols-1 gap-4" data-testid="sheet-editor">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "baseline", justifyContent: "space-between" }}>
        <h3 className="text-lg font-semibold" style={{ margin: 0 }}>{game.white.name} – {game.black.name}</h3>
        <span role="status" style={{ fontSize: "0.8125rem" }} data-testid="sheet-state">{published ? t("isPublic") : `${t("isPrivate")} · ${t(`save.${state}`)}`}</span>
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <PhotoPanel slugOrId={slugOrId} own={own} onChanged={onSaved} />
        {!view && <p className="bg-panel lg:col-span-2" style={{ margin: 0, padding: 14 }}>{t("noPosition")}</p>}
        {view && (
          <div className="grid grid-cols-1 gap-2">
            <PlayBoard view={view} orientation={game.white.id === playerId ? "WHITE" : "BLACK"} onMove={published ? undefined : onBoard} label={t("board")} />
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }} role="group" aria-label={t("steps")}>
              {([["⏮", "first", 0], ["◀", "previous", at - 1], ["▶", "next", at + 1], ["⏭", "last", moves.length]] as const).map(([sign, key, to]) => (
                <button key={key} type="button" className="bg-btn ghost sm" aria-label={t(key)} disabled={to < 0 || to > moves.length || to === at} onClick={() => { setSelected(null); setCursor(to); }}>{sign}</button>
              ))}
              <span style={{ fontSize: "0.8125rem" }}>{at}/{moves.length}</span>
            </div>
            {!published && <p style={{ margin: 0, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{t(at < draft.entries.length ? "boardReplaces" : "boardAdds", { number: numberOf(at) })}</p>}
          </div>
        )}
        {checked && (
          <div className="grid grid-cols-1 gap-3">
            {draft.entries.length === 0 && <p style={{ margin: 0 }}>{t("noMoves")}</p>}
            <ol aria-label={t("moves")} style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: 4, maxHeight: 360, overflowY: "auto" }}>
              {draft.entries.map((e, i) => {
                const c = checked.entries[i];
                const open = c.state !== "ok";
                return (
                  <li key={i} style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                    {(i % 2 === (firstBlack ? 1 : 0) || i === 0) && <span style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{numberOf(i)}</span>}
                    <button
                      type="button"
                      data-testid="sheet-move"
                      data-state={c.state}
                      aria-pressed={selected === i}
                      aria-label={`${numberOf(i)} ${c.san && c.state === "ok" ? inLetters(c.san, draft.letters) : e.text}${open ? `, ${t(`state.${c.state}`)}` : ""}`}
                      onClick={() => select(i)}
                      style={{
                        minHeight: 32, minWidth: 32, padding: "2px 7px", borderRadius: 4, fontFamily: "var(--bg-mono)", cursor: "pointer", color: "inherit",
                        background: selected === i || (selected === null && i + 1 === at) ? "var(--bg-bg2)" : "transparent",
                        border: c.state === "ok" ? "1px solid transparent" : c.state === "waiting" ? "1px dotted var(--bg-muted)" : `2px ${c.state === "unsure" ? "dashed var(--bg-warn)" : "solid var(--bg-err)"}`,
                        fontWeight: open && c.state !== "waiting" ? 700 : 400,
                      }}
                    >
                      {SIGN[c.state]}{c.san && c.state === "ok" ? inLetters(c.san, draft.letters) : e.text || "?"}
                    </button>
                  </li>
                );
              })}
            </ol>
            {!published && current && currentCheck && (
              <div className="bg-panel grid grid-cols-1 gap-2" style={{ padding: 12 }} data-testid="sheet-detail">
                <p style={{ margin: 0 }}><strong>{numberOf(selected!)} {current.text || "?"}</strong> – {t(`state.${currentCheck.state}`)}</p>
                {currentCheck.suggestions.length > 0 && (
                  <div>
                    <p style={{ margin: "0 0 4px", fontSize: "0.8125rem" }}>{t("suggestions")}</p>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {currentCheck.suggestions.map((san) => <button key={san} type="button" className="bg-btn ghost sm" data-testid="sheet-suggestion" onClick={() => put(selected!, san)}>{inLetters(san, draft.letters)}</button>)}
                    </div>
                  </div>
                )}
                <label className="bg-field">
                  <span className="bg-label">{t("written")}</span>
                  <input className="bg-input" key={`${selected}-${current.text}`} defaultValue={current.text} maxLength={20} onBlur={(ev) => { const text = ev.target.value.trim(); if (text !== current.text) settle(draft.entries.map((e, i) => (i === selected ? { text, san: null } : e)), selected!); }} onKeyDown={(ev) => { if (ev.key === "Enter") ev.currentTarget.blur(); }} />
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  <button type="button" className="bg-btn ghost sm" onClick={() => settle([...draft.entries.slice(0, selected!), { text: "", san: null }, ...draft.entries.slice(selected!)], selected!)}>{t("insert")}</button>
                  <button type="button" className="bg-btn ghost sm" onClick={() => settle(draft.entries.filter((_, i) => i !== selected), selected! - 1)}>{t("removeMove")}</button>
                  <button type="button" className="bg-btn ghost sm" onClick={() => settle(draft.entries.slice(0, selected!), selected! - 1)}>{t("removeFrom")}</button>
                </div>
              </div>
            )}
            {!published && (
              <>
                <label className="bg-field">
                  <span className="bg-label">{t("type")}</span>
                  <textarea className="bg-textarea" rows={3} value={typed} placeholder={draft.letters === "de" ? "1. e4 e5 2. Sf3 Sc6" : "1. e4 e5 2. Nf3 Nc6"} onChange={(e) => setTyped(e.target.value)} data-testid="sheet-typed" />
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <button type="button" className="bg-btn ghost sm" onClick={add} disabled={!typed.trim()} data-testid="sheet-add">{t("add")}</button>
                  {reader && <button type="button" className="bg-btn ghost sm" onClick={() => void read()} disabled={busy || !own.sheet?.photos.length}>{t("read")}</button>}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                  <label className="bg-field">
                    <span className="bg-label">{t("letters")}</span>
                    <select className="bg-select" value={draft.letters} onChange={(e) => change({ letters: e.target.value as Letters })}>
                      {LETTERS.map((l) => <option key={l} value={l}>{t(`letter.${l}`)}</option>)}
                    </select>
                  </label>
                  <label className="bg-field">
                    <span className="bg-label">{t("result")}</span>
                    <select className="bg-select" value={draft.resultTag ?? ""} onChange={(e) => change({ resultTag: (e.target.value || null) as ResultTag | null })} data-testid="sheet-result">
                      <option value="">{game.official ? t("asOfficial", { result: game.official }) : t("noResult")}</option>
                      {RESULT_TAGS.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </label>
                </div>
              </>
            )}
            {warnings.map((w) => <p key={w} role="alert" className="bg-panel warn" style={{ margin: 0, padding: "8px 12px" }} data-testid="sheet-differs">⚠ {w}</p>)}
            {published ? (
              <button type="button" className="bg-btn ghost" disabled={busy} onClick={() => void publish(false)} data-testid="sheet-take-back">{t("takeBack")}</button>
            ) : (
              <div>
                <button type="button" className="bg-btn" disabled={busy || !checked.complete} onClick={() => setConfirming(true)} data-testid="sheet-confirm">{t("confirm")}</button>
                {openMoves > 0 && <p style={{ margin: "6px 0 0", fontSize: "0.8125rem" }}>{t("stillOpen", { count: openMoves })}</p>}
              </div>
            )}
          </div>
        )}
      </div>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("confirm")}</DialogTitle></DialogHeader>
          <p style={{ margin: 0 }}>{t("confirmNote", { count: draft.entries.length })}</p>
          {warnings.map((w) => <p key={w} style={{ margin: 0 }}>⚠ {w}</p>)}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
            <button type="button" className="bg-btn ghost sm" onClick={() => setConfirming(false)}>{tc("back")}</button>
            <button type="button" className="bg-btn sm" disabled={busy} onClick={() => void publish(true)} data-testid="sheet-publish">{t("publish")}</button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
