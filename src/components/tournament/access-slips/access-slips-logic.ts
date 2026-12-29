/**
 * Pure parts of the access-slip print view (docs/plans/offline-single-
 * binary.md, Phase 4 C).
 */

/** Slips per A4 sheet: 2 columns × 5 rows, cut along the dashed lines. */
export const SLIPS_PER_SHEET = 10;

export function toSheets<T>(slips: readonly T[], perSheet = SLIPS_PER_SHEET): T[][] {
  const sheets: T[][] = [];
  for (let i = 0; i < slips.length; i += perSheet) sheets.push(slips.slice(i, i + perSheet));
  return sheets;
}

/** The link printed under the QR code without its scheme and fragment: short to type, the code beside it. */
export function shortLink(accessUrl: string): string {
  return accessUrl.replace(/^https?:\/\//, "").replace(/#.*$/, "");
}

export type LinkState = { reachable: true; base?: string } | { reachable: false; reason: "lanOff" | "noAddress" };

/** The message key of a link other devices cannot open, or null. */
export function linkProblemKey(link: LinkState): "lanOff" | "noAddress" | null {
  return link.reachable ? null : link.reason;
}

/**
 * Finding 87c: the players whose valid slip names another address than the
 * one phones reach this server at now (the laptop restarted on another port,
 * or joined another network). Only while links are reachable: otherwise the
 * page already says why no slip opens.
 */
export function slipsForAnotherAddress<P extends { id: string; slipExpiresAt: string | null; printedFor: string | null }>(players: readonly P[], link: LinkState): P[] {
  if (!link.reachable || !link.base) return [];
  return players.filter((p) => p.slipExpiresAt && p.printedFor && p.printedFor !== link.base);
}

/** An address without its scheme, as the slips print it (`http://192.168.1.5:3000` → `192.168.1.5:3000`). */
export function shortBase(base: string): string {
  return base.replace(/^https?:\/\//, "").replace(/\/$/, "");
}
