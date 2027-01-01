"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { PrintSlips } from "@/lib/hall/load-slips";
import { SLIP_LINE, SLIP_PADDING, slipHeight, slipSheets, type Slip } from "@/lib/hall/slips";
import { useGameFormat } from "@/components/match-format/game-format";
import { renderStageRoundLabel } from "@/lib/stages/round-label";
import { fitText } from "@/lib/wam/fit-text";

/** Millimetres: the sheet's margin and the field of a name. */
const MARGIN = 10;
const NAME_WIDTH = 54;

/** Outlined and filled squares, so the slips read the same in black and white. */
const CSS = `
@page { size: A4 portrait; margin: 0; }
.slip-sheet { box-sizing: border-box; width: 210mm; height: 296.5mm; padding: ${MARGIN}mm; background: #fff; color: #000; font-family: Arial, Helvetica, sans-serif; overflow: hidden; }
.slip { box-sizing: border-box; display: grid; grid-template-columns: 24mm ${NAME_WIDTH}mm 1fr ${NAME_WIDTH}mm; align-items: center; column-gap: 2mm; border-bottom: 0.6mm dotted #000; padding: ${SLIP_PADDING}mm 0; }
.slip-board { font-size: 14pt; font-weight: 700; line-height: 1.15; }
.slip-board small { display: block; margin-top: 1mm; font-size: 7.5pt; font-weight: 400; overflow-wrap: anywhere; }
.slip-name { font-weight: 700; line-height: 1.12; text-align: center; overflow-wrap: anywhere; }
.slip-line { height: ${SLIP_LINE}mm; display: flex; align-items: center; justify-content: center; gap: 1.5mm; font-size: 14pt; }
.slip-line i { width: 13mm; height: 7mm; border-bottom: 0.3mm solid #000; }
.slip-format { height: 3mm; margin-bottom: -3mm; font-size: 6.5pt; line-height: 3mm; text-align: center; white-space: nowrap; }
.slip-colour { box-sizing: border-box; width: 4.5mm; height: 4.5mm; border: 0.35mm solid #000; flex: none; }
.slip-colour[data-colour=BLACK] { background: #000; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
@media screen { .slip-sheet { margin: 0 auto 6mm; box-shadow: 0 1px 6px rgb(0 0 0 / 0.3); } }
@media print { .slip-sheet { break-after: page; } .slip-sheet:last-child { break-after: auto; } }`;

/** The slips laid out at the boards: cut along the dotted lines. */
export function SlipsView({ tournamentName, data }: { tournamentName: string; data: PrintSlips }) {
  const t = useTranslations("hall");
  const tc = useTranslations("common");
  const tPrint = useTranslations("print");
  const tRoot = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const round = data.roundLabel ? renderStageRoundLabel(data.roundLabel, tRoot) : `${tc("round")} ${data.round}`;
  return (
    <div className="flex-1 pb-8 print:p-0" style={{ background: "var(--bg-rule)" }}>
      <style>{CSS}</style>
      <div className="sticky top-0 z-10 mb-6 flex flex-wrap items-end gap-3 border-b p-3 print:hidden" style={{ background: "var(--bg-surface)" }} data-testid="print-toolbar">
        <label className="bg-field">
          <span className="bg-label">{tc("round")}</span>
          <select className="bg-select" value={data.round} onChange={(e) => router.replace(`${pathname}?view=slips&round=${e.target.value}`)}>
            {data.rounds.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="bg-btn" onClick={() => window.print()} disabled={data.slips.length === 0} data-testid="print-now">
          {tPrint("printShortLabel")}
        </button>
      </div>
      {data.slips.length === 0 && <p className="p-8 text-center">{t("slipsNone")}</p>}
      <div className="overflow-x-auto print:overflow-visible" data-testid="slip-sheets">
        {slipSheets(data.slips, 296.5 - 2 * MARGIN).map((slips, i) => (
          <section key={i} className="slip-sheet">
            {slips.map((slip) => (
              <SlipSection key={`${slip.group} ${slip.board} ${slip.left.id}`} slip={slip} board={`${tc("board")} ${slip.board}`} note={[tournamentName, round, slip.group].filter(Boolean).join(" · ")} />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

function SlipSection({ slip, board, note }: { slip: Slip; board: string; note: string }) {
  const height = slipHeight(slip);
  const label = useGameFormat();
  const name = (text: string) => (
    <div className="slip-name" style={{ fontSize: `${fitText(text, NAME_WIDTH, height - 2 * SLIP_PADDING, { max: 17 })}pt` }}>
      {text}
    </div>
  );
  return (
    <article className="slip" style={{ height: `${height}mm` }} data-testid="slip">
      <div className="slip-board">
        {board}
        <small style={{ fontSize: `${fitText(note, 24, height - 2 * SLIP_PADDING - 7, { max: 8 })}pt` }}>{note}</small>
      </div>
      {name(slip.left.name)}
      <div>
        {slip.colours.map((left, game) => (
          <div key={game}>
          {slip.formats?.[game] && <div className="slip-format" data-testid="slip-format">{label(slip.formats[game], true)}</div>}
          <div className="slip-line" data-testid="slip-line">
            <span className="slip-colour" data-colour={left} />
            <i />
            <span>-</span>
            <i />
            <span className="slip-colour" data-colour={left === "WHITE" ? "BLACK" : "WHITE"} />
          </div>
          </div>
        ))}
      </div>
      {name(slip.right.name)}
    </article>
  );
}
