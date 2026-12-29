"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useFormatter, useTranslations } from "next-intl";
import type { IssuedSlipView } from "./access-slips-api";
import { shortLink, toSheets } from "./access-slips-logic";

function QrSvg({ value, label }: { value: string; label: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toString(value, { type: "svg", margin: 0, errorCorrectionLevel: "M" })
      .then((s) => live && setSvg(s))
      .catch(() => live && setSvg(null));
    return () => {
      live = false;
    };
  }, [value]);
  return (
    <div
      role="img"
      aria-label={label}
      className="slip-qr"
      // The SVG is the qrcode library's own output for our URL.
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}

/**
 * The printable sheets: A4, 2 × 5 slips, dashed cut lines; each slip with the
 * player, the tournament, a QR code of the access link and the code to type.
 * The codes exist only in this page's memory: reloading loses them (print
 * again = new codes, the old ones stop working).
 */
export function SlipSheets({ tournamentName, slips }: { tournamentName: string; slips: IssuedSlipView[] }) {
  const t = useTranslations("accessSlip");
  const format = useFormatter();
  return (
    <div className="slip-print-root" data-testid="slip-sheets">
      <style>{`
        .slip-sheet { width: 210mm; min-height: 297mm; box-sizing: border-box; padding: 8mm; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: repeat(5, 1fr); background: #fff; color: #111; margin: 0 auto 16px; box-shadow: 0 0 0 1px #ddd; }
        .slip-cell { border: 1px dashed #888; padding: 4mm; display: grid; grid-template-columns: 30mm 1fr; gap: 4mm; align-items: center; overflow: hidden; break-inside: avoid; }
        .slip-qr { width: 30mm; height: 30mm; }
        .slip-qr svg { width: 100%; height: 100%; }
        .slip-code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 15pt; font-weight: 700; letter-spacing: .08em; }
        .slip-small { font-size: 7.5pt; color: #333; line-height: 1.3; word-break: break-all; }
        .slip-name { font-size: 11pt; font-weight: 700; line-height: 1.2; }
        @media (max-width: 900px) { .slip-sheet { width: 100%; min-height: 0; grid-template-columns: 1fr; grid-template-rows: none; } }
        @media print {
          @page { size: A4; margin: 0; }
          body * { visibility: hidden !important; }
          .slip-print-root, .slip-print-root * { visibility: visible !important; }
          .slip-print-root { position: absolute; inset: 0 auto auto 0; }
          .slip-sheet { width: 210mm; height: 297mm; min-height: 0; grid-template-columns: 1fr 1fr; grid-template-rows: repeat(5, 1fr); margin: 0; box-shadow: none; break-after: page; }
        }
      `}</style>
      {toSheets(slips).map((sheet, i) => (
        <section key={i} className="slip-sheet" aria-label={t("sheetLabel", { n: i + 1 })}>
          {sheet.map((s) => (
            <article key={s.playerId} className="slip-cell" data-testid="slip-cell">
              <QrSvg value={s.accessUrl} label={t("qrLabel", { name: s.name })} />
              <div style={{ minWidth: 0 }}>
                <div className="slip-name">{s.name}</div>
                <div className="slip-small">
                  {s.team ? `${s.team} · ` : ""}
                  {tournamentName}
                </div>
                <div className="slip-small" style={{ marginTop: "2mm" }}>{t("slipScan")}</div>
                <div className="slip-small" dir="ltr">{shortLink(s.accessUrl)}</div>
                <div className="slip-small" style={{ marginTop: "1mm" }}>{t("slipCode")}</div>
                <div className="slip-code" dir="ltr" data-testid="slip-code">{s.code}</div>
                <div className="slip-small">{t("slipValidUntil", { date: format.dateTime(new Date(s.expiresAt), { dateStyle: "medium" }) })}</div>
                <div className="slip-small">{t("slipPrivate")}</div>
              </div>
            </article>
          ))}
        </section>
      ))}
    </div>
  );
}
