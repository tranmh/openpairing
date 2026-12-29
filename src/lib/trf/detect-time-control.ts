import type { Tournament as TrfTournament } from "@echecs/trf";

export type TimeControlType = "STANDARD" | "RAPID" | "BLITZ";

/**
 * Infer Standard/Rapid/Blitz from a parsed TRF.
 *
 * The TRF format itself has no explicit field for FIDE's playing-rate
 * classification, so producers stash the rate of play in `122` (timeControl),
 * the `005` comments, or the tournament name. We try keywords first because
 * "Blitz" / "Rapid" / "Schnellschach" in the name is unambiguous; otherwise
 * we extract base minutes (+ optional second-per-move increment) and apply
 * FIDE thresholds — Appendix B (Blitz) caps at `≤ 10`, Appendix A (Rapid) is
 * `> 10` and `< 60`, anything `≥ 60` is Standard.
 */
export function detectTimeControlType(
  trf: Pick<TrfTournament, "name" | "tournamentType" | "comments" | "timeControl">,
): TimeControlType {
  const haystack = [
    trf.name ?? "",
    trf.tournamentType ?? "",
    ...(trf.comments ?? []),
  ].join(" | ");

  // Lookbehind on letters (incl. German umlauts) so we hit compounds like
  // "Blitzturnier" or the start of a string, but skip substrings inside
  // unrelated words ("Sturmblitzableiter", "Therapidemic"). No trailing
  // boundary because the keyword is almost always a prefix in German compounds.
  if (/(?<![a-zäöüß])blitz/i.test(haystack)) return "BLITZ";
  if (/(?<![a-zäöüß])(rapid|schnellschach)/i.test(haystack)) return "RAPID";

  const numericSource = [trf.timeControl ?? "", ...(trf.comments ?? [])].join(" ");
  const parsed = parseBaseAndIncrement(numericSource);
  if (parsed) {
    const estimated = parsed.baseMinutes + parsed.incrementSeconds;
    if (estimated <= 10) return "BLITZ";
    if (estimated < 60) return "RAPID";
    return "STANDARD";
  }

  return "STANDARD";
}

interface ParsedTime {
  baseMinutes: number;
  incrementSeconds: number;
}

function parseBaseAndIncrement(text: string): ParsedTime | null {
  const baseMinutes = extractBaseMinutes(text);
  if (baseMinutes == null) return null;

  // Increment seconds: optional. Same shape with German "Sek" prefix or a
  // double-apostrophe / quote chess-notation suffix.
  const secMatch = text.match(/(\d+)\s*(?:Sek(?:unde)?n?\.?|sec\b|s\b|''|"|′′|″)/i);
  const incrementSeconds = secMatch ? parseInt(secMatch[1]!, 10) : 0;

  return {
    baseMinutes,
    incrementSeconds: Number.isFinite(incrementSeconds) ? incrementSeconds : 0,
  };
}

/**
 * Extract the base playing time (in whole minutes) from a free-form string.
 *
 * We try two passes, in priority order:
 *
 *  1. Explicit unit suffixes — "5 Min.", "10 Minuten", or chess-notation "5'".
 *     A trailing apostrophe must NOT be followed by another digit so we don't
 *     misread "5'30" as 5 minutes.
 *
 *  2. SwissChess shorthand — `122 all/12`, `122 alle/0,2`. The slash form has
 *     no unit, so we accept the bare integer after `all[e]?/`. We require the
 *     number to be followed by a non-digit-non-letter so a stray "all/3Min."
 *     parses as 3 (handled in pass 1 anyway, but the guard prevents matches
 *     like `all/0,2` capturing "0" while skipping "2").
 *
 * Returns `null` (not a fallback `0`) when nothing parseable is found, and
 * skips zero/negative captures so producer codes like "alle/0,2" don't
 * masquerade as a 0-minute time control.
 */
function extractBaseMinutes(text: string): number | null {
  const explicit = text.match(/(\d+)\s*(?:Min(?:ute)?n?\.?|min\b|'(?!\d))/i);
  if (explicit) {
    const n = parseInt(explicit[1]!, 10);
    if (Number.isFinite(n) && n >= 1) return n;
  }
  const shorthand = text.match(/all[e]?\/\s*(\d+)(?![\d.,])/i);
  if (shorthand) {
    const n = parseInt(shorthand[1]!, 10);
    if (Number.isFinite(n) && n >= 1) return n;
  }
  return null;
}
