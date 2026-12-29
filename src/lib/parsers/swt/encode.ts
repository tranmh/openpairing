/**
 * Byte writers of the SwissChess `.SWT` layout (`decode.ts`): little-endian
 * integers and cp1252 text in fixed-width, NUL-terminated slots. Pure: no
 * `node:fs`, no `Buffer`. Shared by the exporter (`src/lib/export/swt-export.ts`),
 * the crafted test files (`__tests__/craft.ts`) and the fixture scrubber
 * (`scripts/decode-swt.ts`).
 */

const cp1252 = new TextDecoder("windows-1252");

/** Character → its cp1252 byte (the inverse of `TextDecoder("windows-1252")`). */
const CP1252_BYTE = new Map<string, number>(
  Array.from({ length: 256 }, (_, b) => [cp1252.decode(new Uint8Array([b])), b] as [string, number]),
);

/** The cp1252 byte of one character, `undefined` when cp1252 has none. */
export function cp1252Byte(ch: string): number | undefined {
  return CP1252_BYTE.get(ch);
}

/** Writes `s` as cp1252 at `offset` (no NUL, no width check). Throws on a character cp1252 lacks. */
export function put(buf: Uint8Array, offset: number, s: string): void {
  [...s].forEach((ch, i) => {
    const b = CP1252_BYTE.get(ch);
    if (b === undefined) throw new Error(`no cp1252 byte for ${ch}`);
    buf[offset + i] = b;
  });
}

export function putU16(buf: Uint8Array, offset: number, v: number): void {
  buf[offset] = v & 0xff;
  buf[offset + 1] = (v >> 8) & 0xff;
}

/** Signed 16-bit, two's complement (the cached ranks and colour balances). */
export function putI16(buf: Uint8Array, offset: number, v: number): void {
  putU16(buf, offset, v < 0 ? v + 0x10000 : v);
}

/** Signed 32-bit little endian. */
export function putI32(buf: Uint8Array, offset: number, v: number): void {
  const u = v < 0 ? v + 0x1_0000_0000 : v;
  buf[offset] = u & 0xff;
  buf[offset + 1] = (u >>> 8) & 0xff;
  buf[offset + 2] = (u >>> 16) & 0xff;
  buf[offset + 3] = (u >>> 24) & 0xff;
}

/**
 * Writes `text` (cp1252) into a slot of `width` bytes, NUL-padded over the
 * whole slot (no stale tail survives). Strict: throws when the text leaves no
 * room for the NUL or has a character cp1252 lacks.
 */
export function writeText(buf: Uint8Array, offset: number, width: number, text: string): void {
  const chars = [...text];
  if (chars.length >= width) throw new Error(`text of ${chars.length} chars does not fit a ${width}-byte slot`);
  buf.fill(0, offset, offset + width);
  chars.forEach((ch, i) => {
    const b = CP1252_BYTE.get(ch);
    if (b === undefined) throw new Error(`character U+${ch.codePointAt(0)!.toString(16)} has no cp1252 byte`);
    buf[offset + i] = b;
  });
}

/** How `encodeCp1252` had to change a text. */
export interface Cp1252Encoding {
  bytes: number[];
  /** Characters outside cp1252 were replaced (diacritics stripped, else "?"). */
  folded: boolean;
}

/**
 * Text → cp1252 bytes. A character cp1252 lacks loses its diacritics (NFD,
 * "ł" → "l" via the small table below, "č" → "c") and, if still unknown,
 * becomes "?". German umlauts and ß are cp1252 and stay as they are.
 */
export function encodeCp1252(text: string): Cp1252Encoding {
  const bytes: number[] = [];
  let folded = false;
  for (const ch of text) {
    const b = CP1252_BYTE.get(ch);
    if (b !== undefined) {
      bytes.push(b);
      continue;
    }
    folded = true;
    const base = (EXTRA_FOLDS[ch] ?? ch.normalize("NFD").replace(/[̀-ͯ]/g, "")) || "?";
    for (const c of base) bytes.push(CP1252_BYTE.get(c) ?? 0x3f);
  }
  return { bytes, folded };
}

/** Letters NFD does not decompose. */
const EXTRA_FOLDS: Record<string, string> = {
  "ł": "l",
  "Ł": "L",
  "đ": "d",
  "Đ": "D",
  "ı": "i",
  "ħ": "h",
  "Ħ": "H",
};

/** What `writeTextLossy` had to do to make a text fit. */
export interface LossyWrite {
  folded: boolean;
  truncated: boolean;
}

/**
 * Writes `text` into a slot like `writeText`, but never throws: characters
 * outside cp1252 are folded (`encodeCp1252`), a text longer than `width - 1`
 * bytes is cut at the slot (room for the NUL). Reports both.
 */
export function writeTextLossy(buf: Uint8Array, offset: number, width: number, text: string): LossyWrite {
  const { bytes, folded } = encodeCp1252(text);
  const truncated = bytes.length > width - 1;
  buf.fill(0, offset, offset + width);
  bytes.slice(0, width - 1).forEach((b, i) => {
    buf[offset + i] = b;
  });
  return { folded, truncated };
}
