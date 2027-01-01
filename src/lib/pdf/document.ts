/**
 * PDF pages with text in a real Unicode font. `pdf-lib` on its own writes the
 * fourteen standard fonts only (no Polish, Czech or Greek name), so the
 * TrueType font is embedded here: its cmap and widths are read, text goes in
 * as glyph numbers, and a ToUnicode table keeps it searchable.
 */
import { inflateRawSync } from "node:zlib";
import { beginText, endText, moveText, PDFDocument, PDFHexString, PDFName, type PDFPage, type PDFRef, popGraphicsState, pushGraphicsState, rgb, setFillingColor, setFontAndSize, showText } from "pdf-lib";
import { LIBERATION_SANS_BOLD, LIBERATION_SANS_REGULAR } from "./liberation-sans";

/** Points per millimetre. */
export const MM = 72 / 25.4;
export const A4 = { width: 210 * MM, height: 297 * MM } as const;

interface FontFile {
  bytes: Buffer;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  bbox: [number, number, number, number];
  glyph: (codePoint: number) => number;
  advance: (glyph: number) => number;
}

function readFont(base64: string): FontFile {
  const bytes = inflateRawSync(Buffer.from(base64, "base64"));
  const tables = new Map<string, number>();
  for (let i = 0; i < bytes.readUInt16BE(4); i++) {
    const at = 12 + i * 16;
    tables.set(bytes.toString("latin1", at, at + 4), bytes.readUInt32BE(at + 8));
  }
  const [head, hhea, hmtx, cmap] = ["head", "hhea", "hmtx", "cmap"].map((name) => tables.get(name)!);
  const metrics = bytes.readUInt16BE(hhea + 34);
  // The Unicode subtable of format 4 (the Basic Multilingual Plane).
  let sub = 0;
  for (let i = 0; i < bytes.readUInt16BE(cmap + 2); i++) {
    const at = cmap + bytes.readUInt32BE(cmap + 8 + i * 8);
    if (bytes.readUInt16BE(at) === 4) sub = at;
  }
  const segments = bytes.readUInt16BE(sub + 6);
  const glyphs = new Map<number, number>();
  for (let s = 0; s < segments; s += 2) {
    const end = bytes.readUInt16BE(sub + 14 + s);
    const start = bytes.readUInt16BE(sub + 16 + segments + s);
    const delta = bytes.readUInt16BE(sub + 16 + 2 * segments + s);
    const rangeAt = sub + 16 + 3 * segments + s;
    const range = bytes.readUInt16BE(rangeAt);
    for (let c = start; c <= end && c !== 0xffff; c++) {
      const raw = range === 0 ? c : bytes.readUInt16BE(rangeAt + range + (c - start) * 2);
      if (raw !== 0) glyphs.set(c, (raw + delta) & 0xffff);
    }
  }
  return {
    bytes,
    unitsPerEm: bytes.readUInt16BE(head + 18),
    ascent: bytes.readInt16BE(hhea + 4),
    descent: bytes.readInt16BE(hhea + 6),
    bbox: [36, 38, 40, 42].map((o) => bytes.readInt16BE(head + o)) as FontFile["bbox"],
    glyph: (c) => glyphs.get(c) ?? 0,
    advance: (g) => bytes.readUInt16BE(hmtx + Math.min(g, metrics - 1) * 4),
  };
}

const files: Partial<Record<"regular" | "bold", FontFile>> = {};
const fontFile = (weight: "regular" | "bold") => (files[weight] ??= readFont(weight === "bold" ? LIBERATION_SANS_BOLD : LIBERATION_SANS_REGULAR));

export class PdfFont {
  readonly key: PDFName;
  private readonly used = new Map<number, number>();

  constructor(
    private readonly doc: PDFDocument,
    private readonly weight: "regular" | "bold",
    readonly ref: PDFRef,
  ) {
    this.key = PDFName.of(weight === "bold" ? "FB" : "FR");
  }

  /** A sign the font lacks: its base letter, else a question mark. */
  private glyphs(text: string): number[] {
    const file = fontFile(this.weight);
    return [...text.normalize("NFC")].flatMap((char) => {
      const known = [char, char.normalize("NFD")[0], "?"].find((c) => file.glyph(c.codePointAt(0)!) !== 0)!;
      const glyph = file.glyph(known.codePointAt(0)!);
      this.used.set(glyph, known.codePointAt(0)!);
      return [glyph];
    });
  }

  width(text: string, size: number): number {
    const file = fontFile(this.weight);
    return (this.glyphs(text).reduce((sum, g) => sum + file.advance(g), 0) / file.unitsPerEm) * size;
  }

  encode(text: string): PDFHexString {
    return PDFHexString.of(this.glyphs(text).map((g) => g.toString(16).padStart(4, "0")).join(""));
  }

  /** The largest size up to `size` at which `text` fits; never cut off. */
  fit(text: string, maxWidth: number, size: number): number {
    const width = this.width(text, size);
    return width <= maxWidth ? size : (size * maxWidth) / width;
  }

  /** Writes the font's objects, once the text is known. */
  finish(): void {
    const { context } = this.doc;
    const file = fontFile(this.weight);
    const scale = 1000 / file.unitsPerEm;
    const name = this.weight === "bold" ? "LiberationSans-Bold" : "LiberationSans";
    const fontFile2 = context.register(context.flateStream(file.bytes, { Length1: file.bytes.length }));
    const descriptor = context.register(
      context.obj({
        Type: "FontDescriptor", FontName: name, Flags: 32, FontBBox: file.bbox.map((v) => Math.round(v * scale)), ItalicAngle: 0,
        Ascent: Math.round(file.ascent * scale), Descent: Math.round(file.descent * scale), CapHeight: 729, StemV: this.weight === "bold" ? 140 : 80, FontFile2: fontFile2,
      }),
    );
    const used = [...this.used].sort(([a], [b]) => a - b);
    const descendant = context.register(
      context.obj({
        Type: "Font", Subtype: "CIDFontType2", BaseFont: name, CIDToGIDMap: "Identity", FontDescriptor: descriptor, DW: 1000,
        CIDSystemInfo: { Registry: PDFHexString.fromText("Adobe"), Ordering: PDFHexString.fromText("Identity"), Supplement: 0 },
        W: used.flatMap(([g]) => [g, [Math.round(file.advance(g) * scale)]]),
      }),
    );
    const hex = (n: number) => n.toString(16).padStart(4, "0");
    const blocks: string[] = [];
    for (let i = 0; i < used.length; i += 100) {
      const part = used.slice(i, i + 100);
      blocks.push(`${part.length} beginbfchar\n${part.map(([g, c]) => `<${hex(g)}> <${hex(c)}>`).join("\n")}\nendbfchar`);
    }
    const toUnicode = context.register(
      context.flateStream(
        `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${blocks.join("\n")}\nendcmap\nend\nend`,
      ),
    );
    context.assign(this.ref, context.obj({ Type: "Font", Subtype: "Type0", BaseFont: name, Encoding: "Identity-H", DescendantFonts: [descendant], ToUnicode: toUnicode }));
  }
}

export interface TextOptions {
  x: number;
  /** The baseline, from the bottom of the page. */
  y: number;
  size: number;
  font: PdfFont;
  align?: "left" | "center" | "right";
  /** Smaller letters when the text is wider than this. */
  maxWidth?: number;
  gray?: number;
}

export class PdfSheet {
  private constructor(
    readonly doc: PDFDocument,
    readonly regular: PdfFont,
    readonly bold: PdfFont,
  ) {}

  static async create(title: string): Promise<PdfSheet> {
    const doc = await PDFDocument.create();
    doc.setTitle(title);
    doc.setProducer("OpenPairing");
    return new PdfSheet(doc, new PdfFont(doc, "regular", doc.context.nextRef()), new PdfFont(doc, "bold", doc.context.nextRef()));
  }

  page(size: { width: number; height: number } = A4): PDFPage {
    const page = this.doc.addPage([size.width, size.height]);
    for (const font of [this.regular, this.bold]) page.node.setFontDictionary(font.key, font.ref);
    return page;
  }

  text(page: PDFPage, value: string, { x, y, size, font, align = "left", maxWidth, gray = 0 }: TextOptions): void {
    if (value === "") return;
    const fitted = maxWidth === undefined ? size : font.fit(value, maxWidth, size);
    const shift = align === "left" ? 0 : font.width(value, fitted) / (align === "center" ? 2 : 1);
    page.pushOperators(pushGraphicsState(), beginText(), setFillingColor(rgb(gray, gray, gray)), setFontAndSize(font.key, fitted), moveText(x - shift, y), showText(font.encode(value)), endText(), popGraphicsState());
  }

  async save(): Promise<Uint8Array<ArrayBuffer>> {
    this.regular.finish();
    this.bold.finish();
    return new Uint8Array(await this.doc.save());
  }
}

/** Splits text into lines no wider than `maxWidth`; a single long word stays whole. */
export function wrapText(font: PdfFont, text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.width(next, size) > maxWidth) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}
