/** Draws the cards of `cards.ts` with cut lines. */
import type { PDFPage } from "pdf-lib";
import { rgb } from "pdf-lib";
import { MM, PdfSheet, type PdfFont } from "@/lib/pdf/document";
import { cardSheet } from "./cards";

export type Card =
  | { kind: "badge"; name: string; club: string | null; tournament: string }
  | { kind: "table"; number: number; tournament: string; round: string; white: { name: string; club: string | null }; black: { name: string; club: string | null } }
  | { kind: "number"; number: number };

/** One or two lines, whichever gives the larger letters: made smaller, never cut off. */
export function fitLines(font: Pick<PdfFont, "width">, text: string, width: number, height: number, max: number): { size: number; lines: string[] } {
  const words = text.trim().split(/\s+/);
  const splits = [[words.join(" ")], ...words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")])];
  return splits
    .map((lines) => ({ lines, size: Math.min(max, height / (1.2 * lines.length), ...lines.map((l) => width / Math.max(font.width(l, 1), 0.001))) }))
    .reduce((best, next) => (next.size > best.size + 0.01 ? next : best));
}

interface Box {
  x: number;
  /** From the top of the sheet. */
  y: number;
  width: number;
  height: number;
}

/** Text in the middle of a box; everything in millimetres, letters in points. */
function block(sheet: PdfSheet, page: PDFPage, font: PdfFont, text: string | null, box: Box, max: number, gray = 0): void {
  if (!text?.trim()) return;
  const { size, lines } = fitLines(font, text, box.width * MM, box.height * MM, max);
  const top = page.getHeight() - (box.y + box.height / 2) * MM + (lines.length * size * 1.2) / 2;
  lines.forEach((line, i) => sheet.text(page, line, { x: (box.x + box.width / 2) * MM, y: top - (i + 0.95) * size * 1.2 + size * 0.1, size, font, align: "center", gray }));
}

function draw(sheet: PdfSheet, page: PDFPage, card: Card, { x, y, width, height }: Box): void {
  const pad = Math.min(width, height) * 0.08;
  const inner = { x: x + pad, width: width - 2 * pad };
  const h = height - 2 * pad;
  const row = (from: number, share: number): Box => ({ ...inner, y: y + pad + h * from, height: h * share });
  if (card.kind === "number") return block(sheet, page, sheet.bold, String(card.number), row(0, 1), 400);
  if (card.kind === "badge") {
    block(sheet, page, sheet.regular, card.tournament, row(0, 0.2), h * 0.5, 0.25);
    block(sheet, page, sheet.bold, card.name, row(0.22, 0.5), h * 1.1);
    return block(sheet, page, sheet.regular, card.club, row(0.76, 0.24), h * 0.55);
  }
  const left = inner.width * 0.27;
  block(sheet, page, sheet.bold, String(card.number), { x: inner.x, y: y + pad, width: left * 0.92, height: h * 0.78 }, 300);
  block(sheet, page, sheet.regular, card.round, { x: inner.x, y: y + pad + h * 0.8, width: left * 0.92, height: h * 0.2 }, h * 0.35, 0.25);
  const names = { x: inner.x + left + 5, width: inner.width - left - 5 };
  // White above, Black below, each with a square of the colour.
  [card.white, card.black].forEach((p, i) => {
    const top = y + pad + h * (i === 0 ? 0 : 0.46);
    const side = Math.min(5, h * 0.09);
    const colour = i === 0 ? rgb(1, 1, 1) : rgb(0, 0, 0);
    page.drawRectangle({ x: (names.x - side - 1.5) * MM, y: page.getHeight() - (top + h * 0.13 + side / 2) * MM, width: side * MM, height: side * MM, borderWidth: 0.8, borderColor: rgb(0, 0, 0), color: colour });
    block(sheet, page, sheet.bold, p.name, { ...names, y: top, height: h * 0.27 }, h * 0.6);
    block(sheet, page, sheet.regular, p.club, { ...names, y: top + h * 0.27, height: h * 0.14 }, h * 0.35);
  });
  block(sheet, page, sheet.regular, card.tournament, { ...names, y: y + pad + h * 0.9, height: h * 0.1 }, h * 0.25, 0.25);
}

export async function cardsPdf(title: string, cards: readonly Card[], size: { width: number; height: number; perPage?: number }): Promise<Uint8Array<ArrayBuffer>> {
  const sheet = await PdfSheet.create(title);
  const { landscape, places } = cardSheet(size.width, size.height, size.perPage);
  for (let i = 0; i < cards.length; i += places.length) {
    const page = sheet.page(landscape ? { width: 297 * MM, height: 210 * MM } : undefined);
    const top = page.getHeight();
    cards.slice(i, i + places.length).forEach((card, n) => {
      const box = { ...places[n], width: size.width, height: size.height };
      draw(sheet, page, card, box);
      page.drawRectangle({ x: box.x * MM, y: top - (box.y + box.height) * MM, width: box.width * MM, height: box.height * MM, borderWidth: 0.4, borderColor: rgb(0.45, 0.45, 0.45), borderDashArray: [3, 2] });
    });
  }
  return sheet.save();
}
