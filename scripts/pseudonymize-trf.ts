/**
 * Pseudonymizes TRF16 files (SwissChess exports of real events) in place:
 *
 *   npx tsx scripts/pseudonymize-trf.ts <dir-or-file.TRF> [...]
 *
 * Pass every file of a fixture set in ONE call: the pseudonyms are numbered by
 * order of first appearance over all files (sorted by path), so the same
 * person carries the same pseudonym and ids in each of them. Nothing in a
 * pseudonym or a fake id is derived from the original value.
 *
 * Replaced: player names, FIDE ids (`001`), national ids (`GER`, `AUT`, … lines),
 * month and day of a birth date, team names (`013`), tournament name (`012`),
 * town (`022`), arbiters (`102` / `112`), and in the free `005` lines the
 * organiser, the licence number, the FIDE event code and every text that is not
 * a known SwissChess phrase or a time control. Kept: birth year, sex, title,
 * rating, federation, points, rank, every round result, dates, time controls.
 *
 * Player lines keep their length and every column. The bytes are handled as
 * Latin-1, so the encoding of the untouched columns and the line endings
 * survive as they are.
 *
 * The originals hold real people, minors among them: never commit them. Run it
 * before the first commit; a second run on the same set changes nothing (the
 * order of first appearance is the same).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

/** 0-based [start, end) columns of a player line, the same in `001` and national lines. */
const NAME = [14, 47] as const;
const ID = [57, 68] as const;
const BIRTH = [69, 79] as const;

const PLAYER_LINE = /^001 [ \d]{4} /;
/** `GER    1 M    Name …`: SwissChess's national rating records. */
const NATIONAL_LINE = /^[A-Z]{3} [ \d]{3}\d /;
const ORGANISER = /^Organiser |bezirk|verein|verband|club|klub|e\.\s?V\./i;
const KEEP_005 = /^SWISS-CHESS |^Individual: |^(Blitz|Rapid)$|\d\s*(Min|Sek)/;

const cut = (line: string, [from, to]: readonly [number, number]) => line.slice(from, to);

function put(line: string, [from, to]: readonly [number, number], value: string, align: "left" | "right"): string {
  const width = Math.min(to, line.length) - from;
  if (width <= 0) return line;
  if (value.length > width) throw new Error(`"${value}" does not fit into ${width} columns`);
  return line.slice(0, from) + (align === "left" ? value.padEnd(width) : value.padStart(width)) + line.slice(from + width);
}

const normalize = (name: string) => name.toLowerCase().replace(/[\s,]+/g, " ").trim();

/** 0 → "A", 25 → "Z", 26 → "AA". */
function letters(n: number): string {
  return (n >= 26 ? letters(Math.floor(n / 26) - 1) : "") + String.fromCharCode(65 + (n % 26));
}

/** Numbers values by order of first appearance, from 1. */
class Numbering {
  private readonly seen = new Map<string, number>();
  of(key: string): number {
    let n = this.seen.get(key);
    if (n === undefined) this.seen.set(key, (n = this.seen.size + 1));
    return n;
  }
}

/**
 * A fake id with the digit count of the original: 99… for 8 and more digits (no
 * federation block starts there), 00… for shorter ones (an id never starts with 0).
 */
export function fakeId(original: string, n: number): string {
  const lead = original.length >= 8 ? "99" : "00";
  const id = lead + String(n).padStart(original.length - 2, "0");
  if (id.length !== original.length) throw new Error(`no fake id of ${original.length} digits for number ${n}`);
  return id;
}

export class TrfPseudonymizer {
  private readonly persons = new Numbering();
  private readonly arbiters = new Numbering();
  private readonly towns = new Numbering();
  private readonly organisers = new Numbering();
  private readonly teams = new Numbering();
  private readonly events = new Numbering();
  /** normalized name + birth year → FIDE id, over all files. */
  private readonly fideIdOf = new Map<string, string>();

  /** `texts`: every file of the set, in the order in which they are rewritten. */
  constructor(texts: string[]) {
    for (const line of texts.flatMap((t) => t.split(/\r?\n/))) {
      if (PLAYER_LINE.test(line)) {
        const id = cut(line, ID).trim();
        if (id) this.fideIdOf.set(this.nameKey(line), id);
      }
    }
  }

  private nameKey(line: string): string {
    return `${normalize(cut(line, NAME))}|${cut(line, BIRTH).slice(0, 4)}`;
  }

  /** `trf`: the text of file number `fileNumber` (from 1). */
  rewrite(trf: string, fileNumber: number): string {
    return trf.replace(/[^\r\n]+/g, (line) => this.line(line, fileNumber));
  }

  private line(line: string, fileNumber: number): string {
    if (PLAYER_LINE.test(line) || NATIONAL_LINE.test(line)) return this.player(line);
    const code = line.slice(0, 3);
    const value = line.slice(4);
    if (!value.trim()) return line;
    const eventName = `Youth tournament ${String(fileNumber).padStart(2, "0")}`;
    switch (code) {
      case "005":
        return `005 ${this.comment(value, eventName)}`;
      case "012":
        return `012 ${this.titled(value, eventName)}`;
      case "013": {
        const width = Math.min(32, value.length);
        const team = `Team ${String(this.teams.of(normalize(value.slice(0, width)))).padStart(2, "0")}`;
        return `013 ${team.padEnd(width)}${value.slice(width)}`;
      }
      case "022":
        return `022 Town ${letters(this.towns.of(normalize(value)) - 1)}`;
      case "102":
      case "112":
        return `${code} ${value.replace(/[^;]*[^;\s][^;]*/g, (person) => this.arbiter(person))}`;
      default:
        return line;
    }
  }

  private player(line: string): string {
    const key = this.fideIdOf.get(this.nameKey(line)) ?? this.nameKey(line);
    const n = this.persons.of(key);
    const id = cut(line, ID).trim();
    const fake = id ? fakeId(id, n) : "";
    const birth = cut(line, BIRTH);
    let out = put(line, NAME, `Player ${String(n).padStart(4, "0")},Test`, "left");
    out = put(out, ID, fake, "right");
    // A full date keeps its year; the file's own "YYYY/  /  " has nothing to hide.
    return put(out, BIRTH, birth.replace(/^(\d{4})(.)\d\d(.)\d\d/, "$1$201$301"), "left");
  }

  private arbiter(person: string): string {
    const id = /\d{6,}/.exec(person)?.[0];
    const name = person.replace(/\/.*$/, "").replace(/,?\s*(ID:\s*)?\d*\s*$/, "");
    // Keyed on the sorted words: "Max Muster" and "Muster, Max" are one arbiter.
    const n = this.arbiters.of(normalize(name).split(" ").sort().join(" "));
    const renamed = person.replace(name.trim(), `Arbiter ${letters(n - 1)}`);
    // Numbered from 9001, away from the players' ids (an arbiter who also plays is not linked to the player).
    return id ? renamed.replace(id, fakeId(id, 9000 + n)) : renamed;
  }

  private comment(value: string, eventName: string): string {
    if (/Event-Code/.test(value)) return this.eventCode(value);
    if (KEEP_005.test(value)) return value;
    if (/^\d+$/.test(value)) return "0".repeat(value.length);
    if (ORGANISER.test(value)) return `Organiser ${letters(this.organisers.of(normalize(value)) - 1)}`;
    return this.titled(value, eventName);
  }

  /** The neutral event name, with the time-control word and event code of the original (the import reads the word). */
  private titled(value: string, eventName: string): string {
    const speed = /blitz|rapid/i.exec(value)?.[0].toLowerCase();
    const code = /\s*\(FIDE-Event-Code:.*$/.exec(value)?.[0] ?? "";
    return eventName + (speed ? ` ${speed[0].toUpperCase()}${speed.slice(1)}` : "") + this.eventCode(code);
  }

  private eventCode(value: string): string {
    return value.replace(/\d{4,}/g, (code) => fakeId(code, this.events.of(code)));
  }
}

function main(args: string[]): void {
  const files = args
    .flatMap((a) => (fs.statSync(a).isDirectory() ? fs.readdirSync(a).map((f) => path.join(a, f)) : [a]))
    .filter((f) => /\.trf$/i.test(f))
    .sort();
  if (files.length === 0) {
    console.error("usage: npx tsx scripts/pseudonymize-trf.ts <dir-or-file.TRF> [...]");
    process.exit(1);
  }
  const texts = files.map((f) => fs.readFileSync(f, "latin1"));
  const pseudo = new TrfPseudonymizer(texts);
  const rewritten = texts.map((text, i) => pseudo.rewrite(text, i + 1));
  files.forEach((f, i) => fs.writeFileSync(f, rewritten[i], "latin1"));
  console.log(`${files.length} files pseudonymized`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
