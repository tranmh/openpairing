/**
 * The text of an uploaded TRF file. TRF has no encoding declaration: most
 * producers write UTF-8 (or ASCII), but Windows producers (Swiss-Manager,
 * older SwissChess / WinSwiss versions) write Windows-1252, where "Müller"
 * is one byte 0xFC that UTF-8 decoding turns into U+FFFD. A file that is
 * valid UTF-8 is read as UTF-8 (a leading BOM dropped); a file with a UTF-16
 * byte-order mark (Windows "Unicode" text, e.g. saved from Notepad) as
 * UTF-16; anything else as Windows-1252, one character per byte, so the TRF
 * columns stay aligned.
 */
const utf8 = new TextDecoder("utf-8", { fatal: true });
const cp1252 = new TextDecoder("windows-1252");

export function decodeTrfBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes);
  }
  try {
    return utf8.decode(bytes);
  } catch {
    return cp1252.decode(bytes);
  }
}
