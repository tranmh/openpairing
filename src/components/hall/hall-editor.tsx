"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";
import { addRows, boardsWithoutTable, doubleBoards, freeSpot, SIZE, type HallItem, type HallLayout, type HallRoom, type ItemKind } from "@/lib/hall/plan";
import { HallMap, type HallMark } from "./hall-map";

interface Template {
  id: string;
  name: string;
  layout: HallLayout;
}

const newId = () => crypto.randomUUID().slice(0, 13);
const number = (value: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(value)) || min));

/** A number that is taken over once it is allowed; what is being typed stays as typed. */
function NumberField({ value, min, max, step = 1, onChange, ...rest }: { value: number | null; min: number; max: number; step?: number; onChange: (value: number) => void; "data-testid"?: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      className="bg-input"
      value={typed ?? value ?? ""}
      onChange={(e) => {
        setTyped(e.target.value);
        const next = Number(e.target.value);
        if (e.target.value !== "" && next >= min && next <= max) onChange(next);
      }}
      onBlur={() => setTyped(null)}
      {...rest}
    />
  );
}

/** Draws the hall: rooms, tables in rows, entrance, stage and labels. Saved with the button. */
export function HallEditor({ tournamentId, initial, needed, templates: stored, onSaved }: { tournamentId: string; initial: HallLayout; needed: readonly number[]; templates: Template[]; onSaved: (layout: HallLayout) => void }) {
  const t = useTranslations("hallPlan");
  const tc = useTranslations("common");
  const [layout, setLayout] = useState<HallLayout>(initial.rooms.length > 0 ? initial : { rooms: [{ id: newId(), name: t("room", { number: 1 }), width: 200, height: 120, items: [] }] });
  const [dirty, setDirty] = useState(false);
  const [roomId, setRoomId] = useState(layout.rooms[0].id);
  const [selected, setSelected] = useState<string | null>(null);
  const [rows, setRows] = useState({ rows: "2", perRow: "5" });
  const [templates, setTemplates] = useState(stored);
  const [templateName, setTemplateName] = useState("");
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const room = layout.rooms.find((r) => r.id === roomId) ?? layout.rooms[0];
  const item = room.items.find((i) => i.id === selected) ?? null;
  const change = (next: HallLayout) => {
    setLayout(next);
    setDirty(true);
  };
  const changeRoom = (next: Partial<HallRoom>) => change({ rooms: layout.rooms.map((r) => (r.id === room.id ? { ...r, ...next } : r)) });
  const changeItem = (id: string, next: Partial<HallItem>) => changeRoom({ items: room.items.map((i) => (i.id === id ? { ...i, ...next } : i)) });
  const highest = Math.max(0, ...layout.rooms.flatMap((r) => r.items.map((i) => i.board ?? 0)));
  const add = (kind: ItemKind) => {
    const id = newId();
    changeRoom({ items: [...room.items, { id, kind, ...freeSpot(room, SIZE[kind]), ...SIZE[kind], rotation: 0, board: kind === "table" ? highest + 1 : null, text: kind === "label" ? t("label") : null }] });
    setSelected(id);
  };

  const doubles = doubleBoards(layout);
  const missing = boardsWithoutTable(layout, needed);
  const marks = new Map<string, HallMark>();
  for (const i of room.items) if (i.kind === "table" && i.board && doubles.includes(i.board)) marks.set(i.id, "double");
  if (item) marks.set(item.id, "selected");

  const request = async <T,>(run: () => ReturnType<typeof apiFetch<T>>, then: (data: T) => void) => {
    setBusy(true);
    try {
      const r = await run();
      if (r.ok) then(r.data);
      else toast.error(r.error ?? tc("actionFailed"));
    } catch {
      toast.error(tc("networkError"));
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    request(() => apiFetch(`/api/tournaments/${tournamentId}/hall`, { method: "PUT", body: layout }), () => {
      setDirty(false);
      toast.success(tc("saved"));
      onSaved(layout);
    });
  const keepTemplate = () =>
    request(() => apiFetch<{ templates: Template[] }>("/api/hall-templates", { method: "POST", body: { name: templateName, layout } }), (data) => {
      setTemplates(data.templates);
      setTemplateName("");
      toast.success(tc("saved"));
    });
  const template = templates.find((x) => x.id === chosen);
  const field = (label: string, input: React.ReactNode, width = 110) => (
    <label className="bg-field" style={{ width }}>
      <span className="bg-label">{label}</span>
      {input}
    </label>
  );

  return (
    <div style={{ display: "grid", gap: 14 }} data-testid="hall-editor">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
        <div role="group" aria-label={t("rooms")} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {layout.rooms.map((r) => (
            <button key={r.id} type="button" className={`bg-btn sm ${r.id === room.id ? "" : "ghost"}`} aria-pressed={r.id === room.id} onClick={() => { setRoomId(r.id); setSelected(null); }}>
              {r.name}
            </button>
          ))}
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={() => {
              const id = newId();
              change({ rooms: [...layout.rooms, { id, name: t("room", { number: layout.rooms.length + 1 }), width: 200, height: 120, items: [] }] });
              setRoomId(id);
              setSelected(null);
            }}
          >
            {t("addRoom")}
          </button>
        </div>
        <span style={{ flex: 1 }} />
        <button type="button" className="bg-btn acc" disabled={busy || !dirty} onClick={() => void save()} data-testid="hall-save">{tc("save")}</button>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
        {field(t("roomName"), <input className="bg-input" maxLength={60} value={room.name} onChange={(e) => changeRoom({ name: e.target.value })} />, 180)}
        {field(t("width"), <NumberField key={room.id} min={2} max={200} step={0.5} value={room.width / 10} onChange={(v) => changeRoom({ width: Math.round(v * 10) })} />)}
        {field(t("depth"), <NumberField key={room.id} min={2} max={200} step={0.5} value={room.height / 10} onChange={(v) => changeRoom({ height: Math.round(v * 10) })} />)}
        {layout.rooms.length > 1 && (
          <button type="button" className="bg-btn ghost sm" onClick={() => { if (room.items.length === 0 || window.confirm(t("deleteRoomAsk", { room: room.name }))) { change({ rooms: layout.rooms.filter((r) => r.id !== room.id) }); setRoomId(layout.rooms.find((r) => r.id !== room.id)!.id); setSelected(null); } }}>
            {t("deleteRoom")}
          </button>
        )}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
        {(["table", "entrance", "stage", "label"] as const).map((kind) => (
          <button key={kind} type="button" className="bg-btn ghost sm" onClick={() => add(kind)}>+ {t(kind)}</button>
        ))}
        {field(t("rows"), <input type="number" min={1} max={40} className="bg-input" value={rows.rows} onChange={(e) => setRows({ ...rows, rows: e.target.value })} />, 80)}
        {field(t("perRow"), <input type="number" min={1} max={40} className="bg-input" value={rows.perRow} onChange={(e) => setRows({ ...rows, perRow: e.target.value })} />, 110)}
        <button type="button" className="bg-btn ghost sm" data-testid="hall-add-rows" onClick={() => change({ rooms: layout.rooms.map((r) => (r.id === room.id ? addRows(r, number(rows.rows, 1, 40), number(rows.perRow, 1, 40), highest + 1, newId) : r)) })}>
          {t("addRows", { first: highest + 1 })}
        </button>
      </div>

      <div aria-live="polite">
        {doubles.length > 0 && <p className="bg-panel warn" style={{ margin: "0 0 6px", padding: "8px 12px" }} data-testid="hall-doubles">⚠ {t("doubles", { boards: doubles.join(", ") })}</p>}
        {missing.length > 0 && <p className="bg-panel warn" style={{ margin: 0, padding: "8px 12px" }} data-testid="hall-missing">⚠ {t("missing", { count: missing.length, boards: missing.slice(0, 30).join(", ") + (missing.length > 30 ? " …" : "") })}</p>}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end", minHeight: 62 }} data-testid="hall-selected">
        {!item && <span style={{ color: "var(--bg-muted)" }}>{t("hint")}</span>}
        {item?.kind === "table" && field(t("boardNumber"), <NumberField key={item.id} min={1} max={9999} value={item.board ?? null} onChange={(v) => changeItem(item.id, { board: Math.round(v) })} data-testid="hall-board" />)}
        {item && item.kind !== "table" && field(t("text"), <input className="bg-input" maxLength={60} value={item.text ?? ""} onChange={(e) => changeItem(item.id, { text: e.target.value })} />, 200)}
        {item && (
          <>
            {field(t("itemWidth"), <NumberField key={item.id} min={0.2} step={0.1} max={200} value={item.width / 10} onChange={(v) => changeItem(item.id, { width: Math.round(v * 10) })} />)}
            {field(t("itemDepth"), <NumberField key={item.id} min={0.2} step={0.1} max={200} value={item.height / 10} onChange={(v) => changeItem(item.id, { height: Math.round(v * 10) })} />)}
            <button type="button" className="bg-btn ghost sm" onClick={() => changeItem(item.id, { rotation: (item.rotation + 345) % 360 })}>↺ {t("turnLeft")}</button>
            <button type="button" className="bg-btn ghost sm" onClick={() => changeItem(item.id, { rotation: (item.rotation + 15) % 360 })} data-testid="hall-turn">↻ {t("turnRight")}</button>
            <button type="button" className="bg-btn ghost sm" onClick={() => { changeRoom({ items: room.items.filter((i) => i.id !== item.id) }); setSelected(null); }}>{tc("delete")}</button>
          </>
        )}
      </div>

      <div style={{ overflow: "auto" }}>
        <div style={{ minWidth: 520 }}>
          <HallMap room={room} marks={marks} onMove={(id, x, y) => changeItem(id, { x, y })} onPress={(i) => setSelected(i.id)} />
        </div>
      </div>

      <details>
        <summary style={{ cursor: "pointer" }}>{t("templates")}</summary>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end", marginTop: 8 }}>
          {templates.length > 0 && (
            <>
              {field(t("template"), <select className="bg-select" value={chosen} onChange={(e) => setChosen(e.target.value)}><option value="">–</option>{templates.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>, 220)}
              <button type="button" className="bg-btn ghost sm" disabled={!template} onClick={() => { if (template && template.layout.rooms.length > 0 && (layout.rooms.every((r) => r.items.length === 0) || window.confirm(t("useAsk")))) { change(template.layout); setRoomId(template.layout.rooms[0].id); setSelected(null); } }}>{t("use")}</button>
              <button type="button" className="bg-btn ghost sm" disabled={!template || busy} onClick={() => template && void request(() => apiFetch(`/api/hall-templates/${template.id}`, { method: "DELETE" }), () => { setTemplates(templates.filter((x) => x.id !== template.id)); setChosen(""); })}>{tc("delete")}</button>
            </>
          )}
          {field(t("templateName"), <input className="bg-input" maxLength={80} value={templateName} onChange={(e) => setTemplateName(e.target.value)} />, 220)}
          <button type="button" className="bg-btn ghost sm" disabled={busy || !templateName.trim()} onClick={() => void keepTemplate()}>{t("keep")}</button>
        </div>
      </details>
    </div>
  );
}
