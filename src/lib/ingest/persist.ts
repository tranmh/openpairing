// Shared persistence sink for tournament ingest. Extracted verbatim (behavior-
// preserving) from src/app/api/tournaments/trf-import/route.ts so the file
// route, the URL-ingest route, and later the cron connectors all converge on
// ONE creation transaction — guaranteeing every ingest path is identical.

import { db } from "@/lib/db";
import { tournamentFormSchema, type TournamentFormValues } from "@/lib/validations/tournament";
import type { Prisma, TournamentStatus } from "@/generated/prisma/client";
import { toTournamentDbData } from "@/lib/validations/tournament-data";
import { isEndBeforeStart } from "@/lib/validations/date-string";
import type { TrfImportInput, TrfImportPlayer } from "@/lib/trf/transform";
import { upsertArbiterAlias } from "@/lib/arbiter/upsert-alias";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { completedAtFor } from "@/lib/completion-clock";
import { lockTournamentWide, rerunOnRoundSetChange, RERUN } from "@/lib/rounds/tournament-wide";
import type { TrfWarning } from "@/lib/trf/transform";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";

export interface IngestContext {
  /** User that will own the created tournament (mandatory createdById FK). */
  createdById: string;
  /**
   * Visibility for the created tournament. Manual imports omit it (→ PUBLISHED
   * via the form default). Cron/backfill ingest passes "DRAFT" so a human
   * reviews republished content before it goes live.
   */
  visibility?: "DRAFT" | "PUBLISHED";
  /** Provenance for idempotent re-sync (set by cron connectors, not manual import). */
  externalSource?: "TRF_URL" | "LICHESS" | "CHESS_RESULTS" | "OPENPAIRING_JSON" | "MANUAL_UPLOAD";
  externalRef?: string;
  sourceContentHash?: string;
}

/**
 * The Player columns of one imported row (all but `tournamentId`), shared by
 * the create and the refresh. `club`, `nationalId`, `clubNumber`, `pkz` and
 * `active` are written only when the importer set them (the SWI / SWT
 * importers do; a TRF import leaves them out and gets the column defaults, as
 * before).
 */
export function importPlayerData(p: TrfImportPlayer) {
  return {
    name: p.name,
    ratingNational: p.ratingNational,
    ratingInternational: p.ratingInternational,
    fideId: p.fideId,
    federation: p.federation,
    sex: p.sex,
    title: p.title,
    birthDate: p.birthDate ? new Date(p.birthDate) : null,
    startingRank: p.startingRank,
    ...(p.club ? { club: p.club } : {}),
    ...(p.nationalId ? { nationalId: p.nationalId } : {}),
    ...(p.clubNumber !== undefined ? { clubNumber: p.clubNumber } : {}),
    ...(p.pkz ? { pkz: p.pkz } : {}),
    ...(p.active !== undefined ? { active: p.active } : {}),
  };
}

export interface PersistResult {
  id: string;
  publicSlug: string;
  warnings: TrfWarning[];
}

/**
 * Persist a normalized TRF import as a new owned tournament (+ players, rounds,
 * pairings, default tiebreak configs), then reconcile status and upsert the
 * chief-arbiter alias (both best-effort). Returns the new tournament id/slug.
 */
/**
 * The imported tournament values through the form schema. The form schema
 * requires a 3-letter federation code. A file may carry a malformed value;
 * drop it here so importing a non-conformant file is never blocked — the
 * arbiter can set a valid code afterwards in the edit form.
 */
export function validateImportTournament(tournament: TournamentFormValues): TournamentFormValues {
  const importFederation = tournament.federation?.trim();
  return tournamentFormSchema.parse({
    ...tournament,
    // The form refuses an end date before the start date; an import keeps
    // the start date and leaves the end date empty (the TRF / SWT
    // transforms already did so with a warning).
    ...(isEndBeforeStart(tournament.dateFrom, tournament.dateTo) ? { dateTo: undefined } : {}),
    federation: /^[A-Za-z]{3}$/.test(importFederation ?? "")
      ? importFederation
      : undefined,
  });
}

/**
 * The Tournament row of a new import (the shared prelude of every import
 * transaction): the validated values, the owner, the inferred status and the
 * provenance of `ctx`; `extra`: columns outside the tournament form.
 */
export function createImportedTournament(
  tx: Pick<Prisma.TransactionClient, "tournament">,
  validatedTournament: TournamentFormValues,
  status: TournamentStatus,
  ctx: IngestContext,
  extra: { allBoardsSameColor?: boolean } = {},
) {
  return tx.tournament.create({
    data: {
      ...toTournamentDbData(validatedTournament),
      ...extra,
      createdById: ctx.createdById,
      status,
      ...(ctx.visibility ? { visibility: ctx.visibility } : {}),
      externalSource: ctx.externalSource ?? null,
      externalRef: ctx.externalRef ?? null,
      sourceContentHash: ctx.sourceContentHash ?? null,
      lastSyncedAt: ctx.externalSource ? new Date() : null,
    },
  });
}

export async function persistTrfImportInput(
  input: TrfImportInput,
  ctx: IngestContext,
): Promise<PersistResult> {
  const validatedTournament = validateImportTournament(input.tournament);

  const created = await db.$transaction(
    async (tx) => {
      const tournament = await createImportedTournament(tx, validatedTournament, input.inferredStatus, ctx);

      const pairingNumberToPlayerId = new Map<number, string>();
      for (const p of input.players) {
        const player = await tx.player.create({
          data: { ...importPlayerData(p), tournamentId: tournament.id },
        });
        pairingNumberToPlayerId.set(p.pairingNumber, player.id);
      }

      for (const r of input.rounds) {
        const round = await tx.round.create({
          data: { roundNumber: r.roundNumber, status: r.status, tournamentId: tournament.id },
        });
        for (const pair of r.pairings) {
          const whiteId = pairingNumberToPlayerId.get(pair.whitePairingNumber);
          const blackId =
            pair.blackPairingNumber != null
              ? pairingNumberToPlayerId.get(pair.blackPairingNumber) ?? null
              : null;
          if (!whiteId) continue;
          await tx.pairing.create({
            data: {
              boardNumber: pair.boardNumber,
              result: pair.result,
              isManual: pair.isManual,
              roundId: round.id,
              whitePlayerId: whiteId,
              blackPlayerId: blackId,
            },
          });
        }
      }

      await tx.tiebreakConfig.createMany({
        data: [
          { tournamentId: tournament.id, tiebreakType: "POINTS", priority: 1 },
          { tournamentId: tournament.id, tiebreakType: "BUCHHOLZ", priority: 2 },
          { tournamentId: tournament.id, tiebreakType: "SONNEBORN_BERGER", priority: 3 },
        ],
      });

      return tournament;
    },
    TOURNAMENT_WRITE_TX,
  );

  // Reconcile the inferred status against the imported rounds so a fully played
  // TRF doesn't linger as "Laufend". Best-effort: the import already succeeded,
  // so a reconciliation hiccup must not fail the request.
  // An import is not a finish: no completion clock, no completion hook.
  await syncTournamentStatus(created.id, db, { imported: true }).catch((e) => {
    console.warn("syncTournamentStatus failed after TRF import:", e);
  });

  if (validatedTournament.chiefArbiter) {
    await upsertArbiterAlias(validatedTournament.chiefArbiter).catch((e) => {
      // Alias upsert is best-effort; the import has already succeeded.
      console.warn("upsertArbiterAlias failed for TRF import:", e);
    });
  }

  return { id: created.id, publicSlug: created.publicSlug, warnings: input.warnings };
}

/**
 * Re-sync an already-ingested tournament in place: replace its players, rounds
 * and pairings from a fresh normalized import while preserving its id,
 * publicSlug, owner and visibility. Only called by the sync engine after it has
 * confirmed the row was NOT locally edited (updatedAt <= lastSyncedAt), so this
 * never clobbers arbiter work. Tiebreak configs are preserved.
 */
export async function refreshTrfImportInput(
  existingId: string,
  input: TrfImportInput,
  ctx: Pick<IngestContext, "sourceContentHash">,
): Promise<PersistResult> {
  const validatedTournament = validateImportTournament(input.tournament);

  // Preserve identity/ownership/visibility fields — only refresh descriptive +
  // config data and the source bookkeeping.
  const dbData = toTournamentDbData(validatedTournament);
  const {
    publicSlug: _slug,
    ...updatableData
  } = dbData;
  void _slug;

  const updated = await rerunOnRoundSetChange((finalAttempt) =>
    db.$transaction(
      async (tx) => {
        // Tournament-wide operation in the global lock order (src/lib/rounds/
        // lock.ts, src/lib/rounds/tournament-wide.ts): every round ascending
        // (a result writer locks its round and then a pairing; deleting the
        // pairings before the rounds would take them in the opposite order),
        // every player FOR UPDATE in one statement (deleted below), the
        // Tournament row, then the round set as a new statement. A round
        // committed while this waited (a generation that held the players or
        // the Tournament row) is not among the locked ones: the transaction
        // ends before any write and runs again with it locked, so the delete
        // never cascades into a round it does not hold and never leaves one
        // behind. A generation that comes later refuses (a pairing insert
        // failing the foreign key of a deleted player, or its Tournament step
        // seeing its predecessor round or its participants gone).
        const lock = await lockTournamentWide(tx, existingId, {
          players: { mode: "delete", playerId: null },
        });
        if (lock.roundsChanged && !finalAttempt) return RERUN;
        // Delete children in FK-safe order (pairings reference players + rounds).
        await tx.pairing.deleteMany({ where: { round: { tournamentId: existingId } } });
        await tx.round.deleteMany({ where: { tournamentId: existingId } });
        await tx.player.deleteMany({ where: { tournamentId: existingId } });

        const tournament = await tx.tournament.update({
          where: { id: existingId },
          data: {
            ...updatableData,
            status: input.inferredStatus,
            // A re-sync is an import: no completion clock (final review, finding 3).
            ...completedAtFor(input.inferredStatus, { imported: true }),
            sourceContentHash: ctx.sourceContentHash ?? null,
            lastSyncedAt: new Date(),
          },
        });

        const pairingNumberToPlayerId = new Map<number, string>();
        for (const p of input.players) {
          const player = await tx.player.create({
            data: { ...importPlayerData(p), tournamentId: tournament.id },
          });
          pairingNumberToPlayerId.set(p.pairingNumber, player.id);
        }

        for (const r of input.rounds) {
          const round = await tx.round.create({
            data: { roundNumber: r.roundNumber, status: r.status, tournamentId: tournament.id },
          });
          for (const pair of r.pairings) {
            const whiteId = pairingNumberToPlayerId.get(pair.whitePairingNumber);
            const blackId =
              pair.blackPairingNumber != null
                ? pairingNumberToPlayerId.get(pair.blackPairingNumber) ?? null
                : null;
            if (!whiteId) continue;
            await tx.pairing.create({
              data: {
                boardNumber: pair.boardNumber,
                result: pair.result,
                isManual: pair.isManual,
                roundId: round.id,
                whitePlayerId: whiteId,
                blackPlayerId: blackId,
              },
            });
          }
        }

        return tournament;
      },
      TOURNAMENT_WRITE_TX,
    ),
  );

  await syncTournamentStatus(updated.id, db, { imported: true }).catch((e) => {
    console.warn("syncTournamentStatus failed after TRF refresh:", e);
  });

  return { id: updated.id, publicSlug: updated.publicSlug, warnings: input.warnings };
}
