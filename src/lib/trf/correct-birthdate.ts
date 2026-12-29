import type { Tournament } from "@echecs/trf";

/**
 * Work around an off-by-one bug in `@echecs/trf`'s parser: it reads the player
 * birth date from columns 71-80, whereas the FIDE TRF16 spec (C.04 Annex-2)
 * fixes it to columns 70-79. As a result the parser silently drops the leading
 * year digit on every spec-compliant file (e.g. swisschess `1971/01/01` is read
 * as `971/01/01`).
 *
 * This re-reads the birth date directly from the raw TRF text and overwrites
 * the parsed value in place. To stay robust against producers that place the
 * date one column right (cols 71-80, as @echecs/trf's own stringifier did
 * before our export fix), it reads the 11-column window 70-80 and trims — the
 * 10-character date sits inside that window in either layout.
 *
 * Pass the SAME text that was handed to `parse` (i.e. after any preprocessing),
 * so line offsets line up with the parsed players.
 */
export function correctParsedBirthDates(
  text: string,
  tournament: Tournament,
): void {
  // Map pairing number -> raw birth-date field (cols 70-80, 0-based 69..79).
  const byPairing = new Map<number, string>();
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("001")) continue;
    const pairingNumber = Number(line.slice(4, 8).trim());
    if (!Number.isInteger(pairingNumber) || pairingNumber <= 0) continue;
    byPairing.set(pairingNumber, line.slice(69, 80).trim());
  }

  for (const player of tournament.players) {
    const raw = byPairing.get(player.pairingNumber);
    if (raw === undefined) continue;
    // Only overwrite when the raw field actually holds a value; an empty field
    // leaves the player without a birth date (matching the parser's behaviour).
    player.birthDate = raw.length > 0 ? raw : undefined;
  }
}
