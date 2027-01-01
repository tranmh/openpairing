/**
 * Do two spellings name the same person? For the FIDE ID check and the
 * duplicate check of the self-registration. Pure.
 */

/** Latin letters that no Unicode decomposition reduces, and the two-letter umlauts. */
const FOLD: [RegExp, string][] = [
  [/ß/g, "ss"], [/ø/g, "o"], [/ł/g, "l"], [/đ|ð/g, "d"], [/æ/g, "a"], [/œ/g, "o"], [/þ/g, "th"], [/ı/g, "i"],
  [/ae/g, "a"], [/oe/g, "o"], [/ue/g, "u"],
];

function fold(name: string): string {
  let s = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  for (const [from, to] of FOLD) s = s.replace(from, to);
  return s;
}

const parts = (name: string) => fold(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The name in one form whatever its order and umlauts: "Müller, Hans" = "Hans Mueller". */
export const canonicalName = (name: string) => parts(name).sort().join(" ");

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Equal, one an initial of the other, or a slip of the pen in a longer name. */
function partsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length === 1 || b.length === 1) return a[0] === b[0];
  const shorter = Math.min(a.length, b.length);
  return shorter >= 4 && distance(a, b) <= (shorter >= 8 ? 2 : 1);
}

export type NameMatch = "same" | "similar" | "different";

/**
 * `same`: the same letters in the same order. `similar`: umlauts, order, a
 * second first name, an initial or a typing slip. A name in another script
 * than the other cannot be compared: `similar`, for the arbiter to look at.
 */
export function compareNames(a: string, b: string): NameMatch {
  const plain = (s: string) => s.trim().toLowerCase().replace(/\s*,\s*/g, ", ").replace(/\s+/g, " ");
  if (plain(a) === plain(b)) return "same";
  const latin = (s: string) => /\p{Script=Latin}/u.test(s);
  if (latin(a) !== latin(b)) return "similar";
  const [x, y] = [parts(a), parts(b)].sort((p, q) => p.length - q.length);
  if (x.length === 0) return "different";
  if ([...x].sort().join("") === [...y].sort().join("") || x.join("") === y.join("")) return "similar";
  if (x.length === 1 && y.length > 1) return "different";
  const left = [...y];
  let full = 0;
  for (const part of [...x].sort((p, q) => q.length - p.length)) {
    const at = left.findIndex((other) => part === other) >= 0 ? left.indexOf(part) : left.findIndex((other) => partsMatch(part, other));
    if (at < 0) return "different";
    if (part.length > 1 && left[at].length > 1) full++;
    left.splice(at, 1);
  }
  return full > 0 ? "similar" : "different";
}
