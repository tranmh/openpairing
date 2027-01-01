/**
 * The largest font size at which a name fits a field of a printed sheet,
 * wrapping between words (and inside a word longer than the line). An estimate
 * from the average letter width of Arial, on the safe side: a name is never
 * cut. Pure, browser-safe.
 */
const MM_PER_PT = 0.3528;
/** Average width of a letter, in em. */
const LETTER = 0.56;
export const LINE_HEIGHT = 1.12;

function linesOf(text: string, letters: number): number {
  let lines = 1;
  let used = 0;
  for (const word of text.split(/(?<=[-\s])/)) {
    const length = word.trimEnd().length;
    if (used > 0 && used + length > letters) {
      lines += 1;
      used = 0;
    }
    if (length > letters) {
      lines += Math.ceil(length / letters) - 1;
      used = length % letters || letters;
    } else used += word.length;
  }
  return lines;
}

/** Points; `width` and `height` of the field in millimetres. */
export function fitText(text: string, width: number, height: number, { max, min = 5 }: { max: number; min?: number }): number {
  for (let size = max; size > min; size -= 0.5) {
    const letters = Math.floor(width / (size * MM_PER_PT * LETTER));
    if (letters >= 3 && linesOf(text, letters) * size * MM_PER_PT * LINE_HEIGHT <= height) return size;
  }
  return min;
}
