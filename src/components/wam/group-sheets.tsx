"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { BracketDiagram, FitNames } from "@/components/knockout/bracket-diagram";
import { boxSize, treeLayout, treeSections } from "@/lib/knockout/diagram-layout";
import { fitText } from "@/lib/wam/fit-text";
import type { GroupSheet } from "@/lib/wam/group-sheets";

/**
 * One A4 page per group: the crosstable to fill in by hand (names of the head
 * row upright, "Place" behind a dotted line), below it the games by round,
 * White on the left. Lines and text only, so a black-and-white printer loses
 * nothing. A name is as large as its field allows, centred, never cut. A group
 * that plays a knockout has its tree instead (`TreeSheet`).
 */
const CSS = `
@page { size: A4 portrait; margin: 0; }
.wam-sheet { box-sizing: border-box; width: 210mm; height: 296.5mm; padding: 11mm 12mm; background: #fff; color: #000; font-family: Arial, Helvetica, sans-serif; overflow: hidden; display: flex; flex-direction: column; }
.wam-sheet header { flex: none; height: 11mm; font-size: 12pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wam-sheet table { flex: none; border-collapse: collapse; table-layout: fixed; color: #000; margin: 0; }
.wam-sheet table th, .wam-sheet table td { border: 0.35mm solid #000; padding: 0; background: none !important; color: #000; text-align: center; vertical-align: middle; font-size: 14pt; }
.wam-sheet table .ws-name { text-align: center; padding: 0 1.5mm; font-weight: 500; overflow-wrap: anywhere; line-height: 1.12; }
.wam-sheet table .ws-corner { font-size: 18pt; font-weight: 700; padding: 0 2mm; text-align: start; vertical-align: bottom; padding-bottom: 2mm; }
.wam-sheet table .ws-head { height: 46mm; }
.wam-sheet .ws-upright { writing-mode: vertical-rl; transform: rotate(180deg); height: 44mm; margin: 0 auto; text-align: center; font-size: 15pt; font-weight: 500; line-height: 1.12; overflow-wrap: anywhere; }
.wam-sheet table .ws-place { border-left: 0.7mm dotted #000; }
.wam-sheet .ws-rounds { flex: 1; min-height: 0; margin-top: 7mm; columns: 2; column-gap: 8mm; font-size: 11pt; }
.wam-sheet .ws-rounds.ws-many { columns: 3; column-gap: 5mm; font-size: 8pt; margin-top: 4mm; }
.wam-sheet .ws-tree { flex: 1; min-height: 0; margin-top: 8mm; overflow: hidden; }
.wam-sheet .ws-tree .ko-tree { overflow: visible; padding: 0; }
.wam-sheet .ws-tree .ko-tree-box { background: #fff; color: #000; border-color: #000; }
.wam-sheet .ws-tree .ko-tree-name { color: #000; white-space: normal; overflow-wrap: anywhere; line-height: 1.12; }
.wam-sheet .ws-round { break-inside: avoid; padding-bottom: 4mm; }
.wam-sheet .ws-many .ws-round { padding-bottom: 1.2mm; }
.wam-sheet .ws-round h2 { font-size: 1.05em; font-weight: 700; margin: 0; border-bottom: 0.35mm solid #000; }
.wam-sheet .ws-game { display: grid; grid-template-columns: 1fr 1fr 13mm; gap: 2mm; align-items: end; padding-top: 1.6mm; line-height: 1.15; }
.wam-sheet .ws-many .ws-game { grid-template-columns: 1fr 1fr 9mm; gap: 1mm; padding-top: 0.4mm; }
.wam-sheet .ws-bye { margin: 0; padding-top: 1.6mm; font-style: italic; }
.wam-sheet .ws-many .ws-bye { padding-top: 0.4mm; }
.wam-sheet .ws-game > * { min-width: 0; overflow-wrap: anywhere; }
.wam-sheet .ws-result { border-bottom: 0.3mm solid #000; text-align: center; white-space: nowrap; min-height: 1.2em; }
@media screen { .wam-sheet { margin: 0 auto 6mm; box-shadow: 0 1px 6px rgb(0 0 0 / 0.3); } }
@media print { .wam-sheet { break-after: page; } .wam-sheet:last-child { break-after: auto; } }
`;

export function GroupSheets({ tournamentName, sheets, initial }: { tournamentName: string; sheets: GroupSheet[]; initial: string[] }) {
  const t = useTranslations("hall");
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  const tPrint = useTranslations("print");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(initial));
  const [results, setResults] = useState(false);
  const all = chosen.size === sheets.length;
  const toggle = (label: string) =>
    setChosen((before) => {
      const next = new Set(before);
      if (!next.delete(label)) next.add(label);
      return next;
    });

  return (
    <div className="flex-1 pb-8 print:p-0" style={{ background: "var(--bg-rule)" }}>
      <style>{CSS}</style>
      <div className="sticky top-0 z-10 mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-b p-3 text-sm print:hidden" style={{ background: "var(--bg-surface)" }} data-testid="group-sheets-toolbar">
        <label className="flex items-center gap-1.5 font-medium">
          <input type="checkbox" checked={all} onChange={() => setChosen(new Set(all ? [] : sheets.map((s) => s.label)))} />
          {tp("allGroups")}
        </label>
        {sheets.map((s) => (
          <label key={s.label} className="flex items-center gap-1.5">
            <input type="checkbox" checked={chosen.has(s.label)} onChange={() => toggle(s.label)} />
            {tc("group")} {s.label}
          </label>
        ))}
        <label className="flex items-center gap-1.5 font-medium">
          <input type="checkbox" checked={results} onChange={(e) => setResults(e.target.checked)} data-testid="with-results" />
          {t("withResults")}
        </label>
        <button type="button" className="bg-btn" onClick={() => window.print()} disabled={chosen.size === 0} data-testid="print-now">
          {tPrint("printShortLabel")}
        </button>
      </div>
      <div className="overflow-x-auto print:overflow-visible">
        {sheets
          .filter((s) => chosen.has(s.label))
          .map((sheet) => (
            <Sheet key={sheet.label} sheet={sheet} results={results} tournamentName={tournamentName} />
          ))}
      </div>
    </div>
  );
}

/** Millimetres. The table is as wide as the page allows, a field at most 22 mm. */
const PAGE_WIDTH = 186;
const NAME_WIDTH = 56;
const PLACE_WIDTH = 20;
/** The head row, and a field for a name in the games by round. */
const HEAD_HEIGHT = 44;
const GAME_NAME = { normal: { width: 34, height: 9, max: 11 }, large: { width: 23, height: 5.2, max: 8 } };

function Sheet({ sheet, results, tournamentName }: { sheet: GroupSheet; results: boolean; tournamentName: string }) {
  const tPairing = useTranslations("pairing");
  const t = useTranslations("hall");
  const tc = useTranslations("common");
  const n = sheet.players.length;
  const field = Math.min(22, (PAGE_WIDTH - NAME_WIDTH - PLACE_WIDTH) / n);
  const height = Math.max(8, Math.min(18, 96 / n));
  // The row numbers of a large group help to find a name in the narrow columns.
  const large = n > 6;
  const label = (name: string) => {
    const row = large ? sheet.players.findIndex((p) => p.name === name) : -1;
    return row < 0 ? name : `${row + 1}. ${name}`;
  };
  const gameName = large ? GAME_NAME.large : GAME_NAME.normal;
  const pt = (text: string, width: number, height: number, max: number) => ({ fontSize: `${fitText(text, width, height, { max })}pt` });
  if (sheet.tree) return <TreeSheet sheet={sheet} results={results} tournamentName={tournamentName} />;
  return (
    <section className={large ? "wam-sheet ws-large" : "wam-sheet"} data-testid="group-sheet">
      <header>{tournamentName}</header>
      <table style={{ width: `${NAME_WIDTH + PLACE_WIDTH + n * field}mm` }}>
        <colgroup>
          <col style={{ width: `${NAME_WIDTH}mm` }} />
          {sheet.players.map((p) => (
            <col key={p.id} style={{ width: `${field}mm` }} />
          ))}
          <col style={{ width: `${PLACE_WIDTH}mm` }} />
        </colgroup>
        <thead>
          <tr>
            <th className="ws-corner" scope="col">
              {tc("group")} {sheet.label}
            </th>
            {sheet.players.map((p) => (
              <th key={p.id} className="ws-head" scope="col">
                <div className="ws-upright" style={pt(label(p.name), HEAD_HEIGHT, field - 1, 17)}>{label(p.name)}</div>
              </th>
            ))}
            <th className="ws-head ws-place" scope="col">
              <div className="ws-upright" style={{ fontWeight: 700 }}>{t("place")}</div>
            </th>
          </tr>
        </thead>
        <tbody>
          {sheet.players.map((p, row) => (
            <tr key={p.id} style={{ height: `${height}mm` }}>
              <th className="ws-name" scope="row" style={pt(`${label(p.name)} (${p.rating})`, NAME_WIDTH - 3, height - 1, 17)}>
                {label(p.name)} ({p.rating})
              </th>
              {sheet.players.map((other, column) => (
                <td key={other.id}>{row === column ? "—" : results ? sheet.cells[row][column] : ""}</td>
              ))}
              <td className="ws-place">{results ? p.place : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={`ws-rounds${large ? " ws-many" : ""}`}>
        {sheet.rounds.map((r) => (
          <div key={r.number} className="ws-round">
            <h2>
              {tc("round")} {r.number}
            </h2>
            {r.games.map((g) => (
              <div key={g.id} className="ws-game">
                <span style={pt(label(g.white), gameName.width, gameName.height, gameName.max)}>{label(g.white)}</span>
                <span style={pt(`– ${label(g.black)}`, gameName.width, gameName.height, gameName.max)}>– {label(g.black)}</span>
                <span className="ws-result">{results ? g.result : ""}</span>
              </div>
            ))}
            {r.byes.map((name) => (
              <p key={name} className="ws-bye">
                {tPairing("bye")}: {label(name)}
              </p>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

/** Millimetres left for the tree under the list of a group, and its largest enlargement. */
const PX_PER_MM = 96 / 25.4;
/** Millimetres a bold letter takes per point: the heading stays on one line. */
const LETTER_BOLD = 0.18;
const TREE_ZOOM = 1.6;
/** A name in a box of the tree, before the enlargement. */
const treeName = (name: string, width: number, height: number) => fitText(name, width / PX_PER_MM, height / PX_PER_MM, { max: 10, min: 4 });

/** A group that plays a knockout: its players with a field for the place, below them the tree to fill in. */
function TreeSheet({ sheet, results, tournamentName }: { sheet: GroupSheet; results: boolean; tournamentName: string }) {
  const t = useTranslations("hall");
  const tc = useTranslations("common");
  const tree = results ? sheet.tree!.current : sheet.tree!.blank;
  const main = treeSections(tree)[0];
  const n = sheet.players.length;
  const row = Math.max(7, Math.min(13, 100 / n));
  const box = main ? boxSize(main.third ? [...main.section.columns, main.third] : main.section.columns) : null;
  const layout = main && box ? treeLayout(main.section.columns, { third: main.third, box }) : null;
  const space = 296 - 22 - 11 - 12 - (n + 1) * row - 8;
  const zoom = layout ? Math.min(TREE_ZOOM, (PAGE_WIDTH * PX_PER_MM) / layout.width, (space * PX_PER_MM) / layout.height) : 1;
  const wide = PAGE_WIDTH - 12 - PLACE_WIDTH - 24;
  return (
    <section className="wam-sheet" data-testid="group-sheet">
      <header>{tournamentName}</header>
      <table style={{ width: `${PAGE_WIDTH}mm` }}>
        <colgroup>
          <col style={{ width: "12mm" }} />
          <col />
          <col style={{ width: "24mm" }} />
          <col style={{ width: `${PLACE_WIDTH}mm` }} />
        </colgroup>
        <thead>
          <tr style={{ height: `${row}mm` }}>
            <th className="ws-corner" scope="colgroup" colSpan={2} style={{ textAlign: "start", verticalAlign: "middle", padding: "0 2mm" }}>
              {tc("group")} {sheet.label}
            </th>
            <th scope="col" style={{ fontSize: "11pt" }}>{tc("rating")}</th>
            <th className="ws-place" scope="col" style={{ fontSize: `${Math.min(11, (PLACE_WIDTH - 2) / (t("place").length * LETTER_BOLD))}pt` }}>{t("place")}</th>
          </tr>
        </thead>
        <tbody>
          {sheet.players.map((p, i) => (
            <tr key={p.id} style={{ height: `${row}mm` }}>
              <td>{i + 1}</td>
              <th className="ws-name" scope="row" style={{ fontSize: `${fitText(p.name, wide - 3, row - 1, { max: 17 })}pt` }}>
                {p.name}
              </th>
              <td>{p.rating}</td>
              <td className="ws-place">{results ? p.place : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {main && (
        <div className="ws-tree">
          <div style={{ zoom }}>
            <FitNames value={treeName}>
              <BracketDiagram section={main.section} winnerRounds={tree.winnerRounds} tree={{ third: main.third }} />
            </FitNames>
          </div>
        </div>
      )}
    </section>
  );
}
