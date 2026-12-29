/**
 * Normalizes alternative-form bye / withdrawal markers to FIDE main-form before parsing.
 *
 * The @echecs/trf parser only emits a RoundResult for slots where the color marker
 * is present (e.g. `0000 - H`). Lichess and some other producers emit alt-form
 * (`       H` with no `0000 -` prefix), which the parser silently drops.
 *
 * This preprocessor walks every `001 ` line, scans the result section in 10-char
 * slots, and rewrites alt-form slots to main-form so the parser sees them.
 *
 * Slot layout (10 chars, starting at column 92 / 0-indexed 91):
 *   chars 0-3: opponent pairing number (right-aligned) or all-blank for bye
 *   char  4:   space
 *   char  5:   color marker ('w' | 'b' | '-' | ' ')
 *   char  6:   space
 *   char  7:   result code
 *   chars 8-9: padding
 */

const RESULT_SECTION_START = 91; // 0-indexed
const SLOT_WIDTH = 10;
// Only bye / withdrawal / unplayed codes belong in an opponent-less slot.
// Played-game codes (1, 0, =, D, W, L) require an opponent; converting them
// to "0000 - X" would silently change semantics.
const ALT_FORM_RESULT_CODES = new Set(["+", "-", "H", "U", "Z", "F"]);

export function preprocessAltFormByes(text: string): string {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.startsWith("001 ")) continue;
    if (line.length <= RESULT_SECTION_START) continue;

    const before = line.slice(0, RESULT_SECTION_START);
    const resultSection = line.slice(RESULT_SECTION_START);
    let rewritten = "";
    let cursor = 0;

    while (cursor < resultSection.length) {
      const slot = resultSection.slice(cursor, cursor + SLOT_WIDTH);
      // A meaningful slot needs at least 8 chars: opponent (0-3) + space (4) + color (5) + space (6) + result (7).
      if (slot.length < 8) {
        rewritten += slot;
        break;
      }

      const opponent = slot.slice(0, 4);
      const color = slot[5];
      const resultChar = slot[7];

      const opponentBlank = opponent.trim() === "";
      const colorBlank = color === " " || color === undefined;
      const isAltFormBye =
        opponentBlank && colorBlank && resultChar !== undefined && ALT_FORM_RESULT_CODES.has(resultChar);

      if (isAltFormBye) {
        // Replace with main-form: "0000 - X  " (10 chars total).
        rewritten += `0000 - ${resultChar}  `;
      } else {
        rewritten += slot;
      }
      cursor += SLOT_WIDTH;
    }

    lines[i] = before + rewritten;
  }
  return lines.join("\n");
}
