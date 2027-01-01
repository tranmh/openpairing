import { RoundStatus } from "@/generated/prisma/client";
import { tournamentDefaults } from "@/lib/validations/tournament";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import type { TrfImportPairing, TrfImportPlayer, TrfImportRound } from "@/lib/trf/transform";
import { normalizeDate } from "@/lib/trf/transform";
import { mapSwiResult } from "./result-mapping";
import { swiPairingSchema, swiPlayerSchema } from "./types";
import type {
  SwiImportResult,
  SwiParseOptions,
  SwiRecordError,
  SwiWarning,
} from "./types";
import { arrayOf, attrsOf, parseSwiRoot } from "./xml";

/**
 * Parse a portal64godwz SWI-XML file into the same target shape the TRF
 * importer produces (`src/lib/trf/transform.ts`) so tournament/player/round
 * creation stays single-sourced. See `types.ts` for the format caveat: this
 * is NOT Swiss-Manager's binary `.SWI` format.
 *
 * Ported from `importSWI` (`import_service.go` ~line 433). Fatal only when
 * the XML itself is malformed or has no `<tournament>` root — matching the
 * Go decoder's `Decode` error path. Individual bad `<player>`/`<pairing>`
 * records are collected as errors/warnings and skipped, never abort the
 * file (mirrors `ImportResult.RecordsErrors` continuing the loop).
 */
export function parseSwiXml(xml: string, opts: SwiParseOptions = {}): SwiImportResult {
  const root = parseSwiRoot(xml);
  const tourAttrs = attrsOf(root);
  const rawPlayers = arrayOf(root.player);
  const rawPairings = arrayOf(root.pairing);

  const errors: SwiRecordError[] = [];
  const warnings: SwiWarning[] = [];
  let recordsSkipped = 0;

  // --- Players ---------------------------------------------------------
  const players: TrfImportPlayer[] = [];
  const seenIds = new Set<number>();
  const unratedIds: number[] = [];

  for (const raw of rawPlayers) {
    const attrs = attrsOf(raw);
    const result = swiPlayerSchema.safeParse(attrs);
    if (!result.success) {
      errors.push({
        code: "INVALID_PLAYER",
        message: `Skipping invalid <player> record: ${result.error.issues
          .map((i) => i.message)
          .join("; ")}`,
        context: { raw: attrs },
      });
      recordsSkipped++;
      continue;
    }

    const p = result.data;
    if (seenIds.has(p.id)) {
      errors.push({
        code: "DUPLICATE_PLAYER_ID",
        message: `Duplicate SWI player id ${p.id} ("${p.name}") — keeping the first occurrence.`,
        context: { id: p.id, name: p.name },
      });
      recordsSkipped++;
      continue;
    }
    seenIds.add(p.id);

    const rating = p.rating ?? 0;
    if (rating <= 0) unratedIds.push(p.id);

    players.push({
      name: p.name,
      title: p.title,
      // The legacy DWZ system's single `rating` attribute is the national
      // (DWZ) rating; there is no separate FIDE field in this XML dialect.
      ratingNational: rating,
      ratingInternational: 0,
      federation: p.country,
      club: p.club,
      startingRank: p.id,
      pairingNumber: p.id,
    });
  }

  if (unratedIds.length > 0) {
    warnings.push({
      code: "MISSING_RATING",
      message: `${unratedIds.length} player(s) have no rating.`,
      context: { ids: unratedIds },
    });
  }

  // --- Pairings ----------------------------------------------------------
  const roundMap = new Map<number, TrfImportPairing[]>();

  for (const raw of rawPairings) {
    const attrs = attrsOf(raw);
    const result = swiPairingSchema.safeParse(attrs);
    if (!result.success) {
      errors.push({
        code: "INVALID_PAIRING",
        message: `Skipping invalid <pairing> record: ${result.error.issues
          .map((i) => i.message)
          .join("; ")}`,
        context: { raw: attrs },
      });
      recordsSkipped++;
      continue;
    }

    const pr = result.data;
    if (!seenIds.has(pr.white) || !seenIds.has(pr.black)) {
      errors.push({
        code: "UNKNOWN_PLAYER_REF",
        message: `Pairing round ${pr.round} references an unknown player id (white=${pr.white}, black=${pr.black}).`,
        context: { round: pr.round, white: pr.white, black: pr.black },
      });
      recordsSkipped++;
      continue;
    }

    const mapped = mapSwiResult(pr.result);
    if (mapped.unrecognized) {
      warnings.push({
        code: "UNRECOGNIZED_RESULT",
        message: `Unrecognized result token "${pr.result}" in round ${pr.round} (white=${pr.white}, black=${pr.black}) — recorded as NOT_PLAYED.`,
        context: { round: pr.round, result: pr.result },
      });
    }

    const list = roundMap.get(pr.round) ?? [];
    list.push({
      boardNumber: list.length + 1,
      whitePairingNumber: pr.white,
      blackPairingNumber: pr.black,
      result: mapped.result,
      isManual: false,
    });
    roundMap.set(pr.round, list);
  }

  const rounds: TrfImportRound[] = Array.from(roundMap.keys())
    .sort((a, b) => a - b)
    .map((roundNumber) => ({
      roundNumber,
      // Every pairing that reaches here already carries a result (the SWI
      // dialect has no separate "scheduled but unplayed" pairing concept),
      // so each emitted round is complete by construction.
      status: RoundStatus.COMPLETED,
      pairings: roundMap.get(roundNumber)!,
    }));

  // --- Tournament ----------------------------------------------------------
  const declaredRounds = rounds.length > 0 ? Math.max(...rounds.map((r) => r.roundNumber)) : 1;
  const tournament: TournamentFormValues = {
    ...tournamentDefaults,
    // An imported tournament has its field.
    registrationOpen: false,
    name: tourAttrs.name?.trim() || opts.fallbackName?.trim() || "Imported Tournament",
    type: opts.typeOverride ?? "SWISS",
    rounds: declaredRounds,
    timeControl: tourAttrs.time_control || undefined,
    chiefArbiter: tourAttrs.chief_arbiter || undefined,
    location: tourAttrs.location || undefined,
    dateFrom: normalizeDate(tourAttrs.date),
    ratedFide: opts.ratedFide ?? false,
    ratedNational: opts.ratedNational ?? false,
    remarks: "Imported from SWI-XML (portal64godwz legacy format)",
  };

  const totalPairings = rounds.reduce((sum, r) => sum + r.pairings.length, 0);

  return {
    tournament,
    players,
    rounds,
    errors,
    warnings,
    recordsProcessed: 1 + players.length + totalPairings,
    recordsSkipped,
  };
}
