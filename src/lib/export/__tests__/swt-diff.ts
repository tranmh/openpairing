/**
 * Byte comparison of two `.SWT` files of one layout, classified by region and
 * offset within the region's unit (header, player cards, team cards, player
 * records, team records). Reports offsets and counts only — never the bytes,
 * so no name of a real file can leak into a test log.
 */
import {
  CARD_SIZE,
  HEADER_SIZE,
  OFF,
  RECORD_MEMBER_NUMBER_COPY,
  RECORD_SIZE,
  RECORD_WIDTH,
  TEAM_NAME_WIDTH,
  type TextSlot,
} from "@/lib/parsers/swt/decode";
import { HEADER_UNREAD_TEXT } from "@/lib/parsers/swt/layout";

export type SwtRegion = "header" | "playerCards" | "teamCards" | "playerRecords" | "teamRecords";

export interface SwtDiffByte {
  region: SwtRegion;
  /** Offset within the unit (header: absolute; card: 0-18; record: 0-654). */
  offset: number;
  /** The unit's index (entry / team; cards: entry · rounds + round). */
  unit: number;
  /** A byte after the NUL of a text slot in the original (a stale tail; the exporter writes 0). */
  staleTail?: boolean;
}

export interface SwtShape {
  entries: number;
  teams: number;
  rounds: number;
}

export function regionOf(pos: number, s: SwtShape): SwtDiffByte {
  if (pos < HEADER_SIZE) return { region: "header", offset: pos, unit: 0 };
  let p = pos - HEADER_SIZE;
  const playerCards = s.entries * s.rounds * CARD_SIZE;
  if (p < playerCards) return { region: "playerCards", offset: p % CARD_SIZE, unit: Math.floor(p / CARD_SIZE) };
  p -= playerCards;
  const teamCards = s.teams * s.rounds * CARD_SIZE;
  if (p < teamCards) return { region: "teamCards", offset: p % CARD_SIZE, unit: Math.floor(p / CARD_SIZE) };
  p -= teamCards;
  const playerRecords = s.entries * RECORD_SIZE;
  if (p < playerRecords) return { region: "playerRecords", offset: p % RECORD_SIZE, unit: Math.floor(p / RECORD_SIZE) };
  p -= playerRecords;
  return { region: "teamRecords", offset: p % RECORD_SIZE, unit: Math.floor(p / RECORD_SIZE) };
}

/** The text slots of a file (absolute offsets): header slots, unread header text, record and team-name slots. */
export function textSlots(s: SwtShape): TextSlot[] {
  const out: TextSlot[] = [...Object.values(OFF.header), ...HEADER_UNREAD_TEXT];
  const records = HEADER_SIZE + (s.entries + s.teams) * s.rounds * CARD_SIZE;
  const recordSlots: TextSlot[] = [
    ...(Object.keys(RECORD_WIDTH) as (keyof typeof RECORD_WIDTH)[]).map((k) => ({ at: OFF.record[k], width: RECORD_WIDTH[k] })),
    { at: RECORD_MEMBER_NUMBER_COPY, width: RECORD_WIDTH.memberNumber },
  ];
  for (let i = 0; i < s.entries; i++) {
    for (const slot of recordSlots) out.push({ at: records + i * RECORD_SIZE + slot.at, width: slot.width });
  }
  for (let i = 0; i < s.teams; i++) {
    out.push({ at: records + (s.entries + i) * RECORD_SIZE + OFF.teamRecord.name, width: TEAM_NAME_WIDTH });
  }
  return out;
}

/** Per byte: whether it lies after the first NUL of a text slot of `original`. */
function staleTails(original: Uint8Array, s: SwtShape): Uint8Array {
  const mask = new Uint8Array(original.length);
  for (const slot of textSlots(s)) {
    const nul = original.subarray(slot.at, slot.at + slot.width).indexOf(0);
    if (nul >= 0) mask.fill(1, slot.at + nul + 1, slot.at + slot.width);
  }
  return mask;
}

/**
 * The differing bytes of `original` and `exported` (same length required).
 * A byte after the NUL of a text slot of the original that the export
 * writes 0 is marked `staleTail` (SwissChess leaves old text behind the NUL;
 * the exporter clears whole slots).
 */
export function diffSwt(original: Uint8Array, exported: Uint8Array, shape: SwtShape): SwtDiffByte[] {
  if (original.length !== exported.length) throw new Error(`length ${original.length} != ${exported.length}`);
  const stale = staleTails(original, shape);
  const out: SwtDiffByte[] = [];
  for (let i = 0; i < original.length; i++) {
    if (original[i] === exported[i]) continue;
    const d = regionOf(i, shape);
    if (stale[i] && exported[i] === 0) d.staleTail = true;
    out.push(d);
  }
  return out;
}

/** A reviewed difference: bytes of `region` at `from`…`to` (inclusive, offset in the unit) may differ. */
export interface SwtAllowance {
  region: SwtRegion;
  from: number;
  to: number;
  /** Only for this kind of file (absent: both). */
  kind?: "individual" | "team";
  reason: string;
}

export function allowed(d: SwtDiffByte, list: readonly SwtAllowance[], kind: "individual" | "team"): boolean {
  return (
    d.staleTail === true ||
    list.some((a) => a.region === d.region && d.offset >= a.from && d.offset <= a.to && (a.kind ?? kind) === kind)
  );
}

/** "region@offset" → count, sorted, for a compact summary. */
export function summarize(diffs: readonly SwtDiffByte[]): Record<string, number> {
  const m = new Map<string, number>();
  for (const d of diffs) {
    const k = d.staleTail ? `staleTail:${d.region}` : `${d.region}@${d.offset}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return Object.fromEntries([...m].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })));
}
