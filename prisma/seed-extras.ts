import type { PrismaClient } from "../src/generated/prisma/client.js";
import sharp from "sharp";
import { PLAYER_POOL } from "./seed/players";
import { rootId, type SeedWriteContext } from "./seed/context";
import { seedName, seedSlug } from "./seed/names";
// ─── Real domain modules, imported rather than re-implemented ──────────────
// Same rationale as seed-stages.ts: every module below is pure (no `@/lib/db`
// in its import graph), so the seed writes through the exact same code paths
// the app uses instead of a hand-rolled copy that could drift from them.
import { getStorage, imageObjectKeys } from "../src/lib/storage";
import { processImage } from "../src/lib/storage/image";
import { backupSchema } from "../src/lib/validations/backup";
import { resultDisputeRequestSchema } from "../src/lib/validations/dispute";
import { broadcastSourceSchema } from "../src/lib/validations/broadcast";

/**
 * Coverage-gap seed data (feature areas that had ZERO rows on a fresh DB,
 * making them undemoable). Each of the five gaps below reads/patches
 * tournaments that `seed.ts` / `seed-stages.ts` already created — this module
 * runs LAST, after every named tournament it looks up already exists.
 *
 *   1. ResultDispute   — 1 PENDING + 1 RESOLVED, on the ResultSubmission
 *      tournament (DEMO Swiss Self Registration, round 1).
 *   2. BroadcastSource + BroadcastGame — 1 ACTIVE PGN_URL source + 3
 *      BroadcastGame rows (2 FINISHED, 1 LIVE) on DEMO Swiss In Progress R3.
 *   3. RatingList + RatingListEntry — one DWZ + one FIDE_STANDARD list,
 *      ~40 entries each, drawn from PLAYER_POOL so player-search demos find
 *      real names. NOT tournament-scoped — cleaned up explicitly below.
 *   4. TournamentBackup — 3 rows (oldest → newest) on the journey-bundle
 *      showcase tournament, which already declares `autoBackup: true`.
 *   5. heroImageUrl + TournamentImage — data-URI hero banners on 3 showcase
 *      tournaments, plus 2 real stored images (BANNER + GALLERY) on a 4th,
 *      written through the actual storage provider + `processImage` so the
 *      restore/gallery UI has real, non-broken bytes to serve.
 *
 * Every payload that has an exported Zod schema is `.parse()`d against it
 * before the write (mirrors seed-stages.ts's self-check discipline) — so a
 * validation-schema change breaks the seed loudly instead of leaving
 * unloadable/inconsistent rows behind. Not every model has one exported
 * (e.g. the dispute *resolution* PATCH body is inlined in its route file),
 * in which case the write mirrors the route's Prisma call directly.
 *
 * NOT in scope (see the task's own carve-outs):
 *  - Double-elim / WAM-KO bracket structures: generator-owned at runtime;
 *    fabricating rows risks drifting from the real bracket engine. The
 *    multi-stage pipelines (seed-stages.ts) already cover bracket demos.
 *  - Magic-link tokens: ephemeral by design, nothing to demo in a listing.
 *  - BackupHeartbeat: this is the GLOBAL nightly-DB-dump watchdog singleton
 *    (`src/lib/notify/backup-watchdog-cron.ts`), unrelated to the
 *    per-tournament TournamentBackup "restore list" this task is about.
 *    Seeding a fake "last successful system backup" timestamp would assert
 *    something false about the deployment, so it's left alone.
 *
 * Cleanup:
 *  - ResultDispute, BroadcastSource, BroadcastGame, TournamentBackup,
 *    TournamentImage all carry a `tournamentId` FK with `onDelete: Cascade`
 *    (directly, or transitively via Pairing/Round → Tournament, all also
 *    Cascade) — the seed's clean-up of an earlier run's tournaments
 *    (`seed/cleanup.ts`; offline: the recorded tournaments' removal) already
 *    removes every row this module adds to those tournaments.
 *  - RatingList/RatingListEntry are the one exception: RatingList has no
 *    tournamentId at all. `seed/cleanup.ts` deletes the seed's lists by their
 *    `validityPeriod` prefix; offline they are recorded roots
 *    (`rootId(…, "ratingList")`) and removed by id.
 *  - Known limitation (not a bug): TournamentImage bytes live under
 *    `storage/tournaments/<tournamentId>/<imageId>/...`. Because the parent
 *    tournament is deleted and recreated (new id) on every seed run, the
 *    previous run's blobs are orphaned rather than overwritten. Per the
 *    task brief, `storage/` is untracked/ignored — this mirrors that and
 *    is not cleaned up here.
 */

export interface ExtrasSeedContext {
  adminId: string;
  arbiterId: string;
  /**
   * The id of a tournament this seed run created, by name (undefined: not
   * created). Never a lookup in the database: offline, a user's tournament
   * of the same name must not be touched.
   */
  tournamentId: (name: string) => string | undefined;
  write: SeedWriteContext;
}

export async function seedExtras(
  prisma: PrismaClient,
  ctx: ExtrasSeedContext,
): Promise<void> {
  await seedResultDisputes(prisma, ctx);
  await seedBroadcast(prisma, ctx);
  await seedRatingLists(prisma, ctx);
  await seedBackups(prisma, ctx);
  await seedPhotos(prisma, ctx);
}

// ─── Small shared helpers ───────────────────────────────────────────────────

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Deterministic gradient-with-label placeholder, rasterized from SVG. */
async function renderPlaceholderPng(opts: {
  width: number;
  height: number;
  from: string;
  to: string;
  label: string;
}): Promise<Buffer> {
  const { width, height, from, to, label } = opts;
  const fontSize = Math.round(height / 9);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0%" stop-color="${from}"/><stop offset="100%" stop-color="${to}"/>
</linearGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/>
<text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" font-size="${fontSize}" fill="rgba(255,255,255,0.92)">${escapeXml(label)}</text>
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// ─── 1. ResultDispute ───────────────────────────────────────────────────────

/** The claim a disputing player would plausibly raise against a recorded result. */
const DISPUTE_FLIP: Record<string, "WHITE_WIN" | "BLACK_WIN" | "DRAW"> = {
  WHITE_WIN: "BLACK_WIN",
  WHITE_WIN_FORFEIT: "BLACK_WIN",
  BLACK_WIN: "WHITE_WIN",
  BLACK_WIN_FORFEIT: "WHITE_WIN",
  DRAW: "WHITE_WIN",
  DOUBLE_FORFEIT: "DRAW",
  DRAW_FORFEIT: "WHITE_WIN",
};

async function seedResultDisputes(
  prisma: PrismaClient,
  ctx: ExtrasSeedContext,
): Promise<void> {
  // DEMO Swiss Self Registration: BOTH_CONFIRM + round 1 already has
  // ResultSubmission rows (createResultSubmissions in the seed) — the one
  // seeded tournament where "a player disputes an already-recorded result"
  // is a natural fit.
  const name = seedName("Swiss Self Registration");
  const tournamentId = ctx.tournamentId(name);
  if (!tournamentId) {
    ctx.write.log(`  [extras] Skipping ResultDispute seed: '${name}' not created.`);
    return;
  }
  const tournament = { id: tournamentId };
  const round1 = await prisma.round.findFirst({
    where: { tournamentId: tournament.id, roundNumber: 1 },
    select: { id: true },
  });
  const pairings = round1
    ? await prisma.pairing.findMany({
        where: { roundId: round1.id, blackPlayerId: { not: null } },
        orderBy: { boardNumber: "asc" },
      })
    : [];
  if (pairings.length < 4) {
    ctx.write.log("  [extras] Skipping ResultDispute seed: expected >=4 round-1 pairings.");
    return;
  }

  // Board 1 → still open (mirrors POST /disputes: the raiser is the
  // opponent of whoever the game's result currently favors).
  const openPairing = pairings[0]!;
  const openClaim = DISPUTE_FLIP[openPairing.result] ?? "WHITE_WIN";
  const openReason =
    "Recorded as a loss but I actually won on time after my opponent's flag fell — requesting review.";
  resultDisputeRequestSchema.parse({
    pairingId: openPairing.id,
    raisedByPlayerId: openPairing.blackPlayerId!,
    claimedResult: openClaim,
    reason: openReason,
  });
  await prisma.resultDispute.create({
    data: {
      pairingId: openPairing.id,
      raisedByPlayerId: openPairing.blackPlayerId!,
      claimedResult: openClaim,
      reason: openReason,
      status: "PENDING",
    },
  });

  // Board 4 → already resolved by the arbiter (mirrors PATCH
  // /disputes/[disputeId]: status=RESOLVED + finalResult also rewrites the
  // pairing's result, exactly like the real route does).
  const resolvedPairing = pairings[3]!;
  const resolvedClaim = DISPUTE_FLIP[resolvedPairing.result] ?? "WHITE_WIN";
  const resolvedReason =
    "Result was entered as a draw but the game actually continued to checkmate — see attached scoresheet.";
  resultDisputeRequestSchema.parse({
    pairingId: resolvedPairing.id,
    raisedByPlayerId: resolvedPairing.whitePlayerId,
    claimedResult: resolvedClaim,
    reason: resolvedReason,
  });
  await prisma.resultDispute.create({
    data: {
      pairingId: resolvedPairing.id,
      raisedByPlayerId: resolvedPairing.whitePlayerId,
      claimedResult: resolvedClaim,
      reason: resolvedReason,
      status: "RESOLVED",
      resolution:
        "Reviewed scoresheets with both players; result corrected as claimed.",
      resolvedAt: new Date(),
      resolvedByUserId: ctx.arbiterId,
    },
  });
  await prisma.pairing.update({
    where: { id: resolvedPairing.id },
    data: { result: resolvedClaim },
  });

  ctx.write.log(`  Extras: 2 ResultDispute rows (1 PENDING, 1 RESOLVED) on ${name}.`);
}

// ─── 2. Broadcast (PGN_URL source + games) ──────────────────────────────────

interface GameBundle {
  moves: string;
  currentFen: string;
  moveCount: number;
  whiteClockSec: number | null;
  blackClockSec: number | null;
}

// Movetext + FEN pairs lifted straight from the codebase's own tested crafted
// PGN fixtures (src/lib/broadcast/__tests__/fixtures/crafted/*.pgn) so every
// position here is one `parseMultiGamePgn` (and the unit tests around it)
// already prove is legal and produces exactly this FEN — nothing hand-derived.
const SCHOLARS_MATE: GameBundle = {
  // two-games-clk.pgn, game 1
  moves: "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#",
  currentFen: "r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4",
  moveCount: 7,
  whiteClockSec: 1 * 3600 + 22 * 60, // 4920
  blackClockSec: 1 * 3600 + 20 * 60 + 30, // 4830
};
const FOOLS_MATE: GameBundle = {
  // result-update-after.pgn (no %clk in the source fixture — left null here too)
  moves: "1. f4 e6 2. g4 Qh4#",
  currentFen: "rnb1kbnr/pppp1ppp/4p3/8/5PPq/8/PPPPP2P/RNBQKBNR w KQkq - 1 3",
  moveCount: 4,
  whiteClockSec: null,
  blackClockSec: null,
};
const REPETITION_DRAW: GameBundle = {
  // missing-board-tags.pgn, game 2
  moves: "1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8",
  currentFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 8 5",
  moveCount: 8,
  whiteClockSec: null,
  blackClockSec: null,
};
const LIVE_OPENING: GameBundle = {
  // two-games-clk.pgn, game 2 (still "*" — ongoing)
  moves: "1. d4 d5 2. c4",
  currentFen: "rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq - 0 2",
  moveCount: 3,
  whiteClockSec: 1 * 3600 + 25 * 60, // 5100
  blackClockSec: 1 * 3600 + 28 * 60 + 45, // 5325
};

function bundleForResult(result: string): GameBundle {
  if (result === "WHITE_WIN" || result === "WHITE_WIN_FORFEIT") return SCHOLARS_MATE;
  if (result === "BLACK_WIN" || result === "BLACK_WIN_FORFEIT") return FOOLS_MATE;
  return REPETITION_DRAW;
}

function pgnResultTag(result: string): "1-0" | "0-1" | "1/2-1/2" {
  if (result === "WHITE_WIN" || result === "WHITE_WIN_FORFEIT") return "1-0";
  if (result === "BLACK_WIN" || result === "BLACK_WIN_FORFEIT") return "0-1";
  return "1/2-1/2";
}

/** "Maximilian Fischer" → "Fischer, Maximilian" (PGN's conventional name order). */
function toPgnName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name;
  const last = parts[parts.length - 1];
  const given = parts.slice(0, -1).join(" ");
  return `${last}, ${given}`;
}

function buildSingleGamePgn(opts: {
  event: string;
  round: number;
  board: number;
  white: string;
  black: string;
  resultTag: string;
  moves: string;
}): string {
  const { event, round, board, white, black, resultTag, moves } = opts;
  return [
    `[Event "${escapeXml(event)}"]`,
    `[Round "${round}"]`,
    `[Board "${board}"]`,
    `[White "${toPgnName(white)}"]`,
    `[Black "${toPgnName(black)}"]`,
    `[Result "${resultTag}"]`,
    ``,
    `${moves} ${resultTag}`,
  ].join("\n");
}

async function seedBroadcast(prisma: PrismaClient, ctx: ExtrasSeedContext): Promise<void> {
  const name = seedName("Swiss In Progress R3");
  const tournamentId = ctx.tournamentId(name);
  if (!tournamentId) {
    ctx.write.log(`  [extras] Skipping broadcast seed: '${name}' not created.`);
    return;
  }
  const tournament = { id: tournamentId, name };

  const sourceInput = {
    kind: "PGN_URL" as const,
    url: `https://broadcast.example-federation.test/live/${seedSlug("swiss-in-progress")}/round.pgn`,
    pollSeconds: 15,
    roundId: null,
    boardMapping: null,
    suggestResults: true,
  };
  broadcastSourceSchema.parse(sourceInput);

  const source = await prisma.broadcastSource.create({
    data: {
      tournamentId: tournament.id,
      kind: sourceInput.kind,
      status: "ACTIVE",
      url: sourceInput.url,
      pollSeconds: sourceInput.pollSeconds,
      suggestResults: sourceInput.suggestResults,
      lastPolledAt: new Date(Date.now() - 30_000),
      lastModified: new Date(Date.now() - 60_000).toUTCString(),
    },
  });

  const round2 = await prisma.round.findFirst({
    where: { tournamentId: tournament.id, roundNumber: 2 },
  });
  const round3 = await prisma.round.findFirst({
    where: { tournamentId: tournament.id, roundNumber: 3 },
  });
  if (!round2 || !round3) {
    ctx.write.log(
      "  [extras] Skipping BroadcastGame rows: expected rounds 2 (COMPLETED) and 3 (current) missing.",
    );
    return;
  }

  const finishedPairings = await prisma.pairing.findMany({
    where: { roundId: round2.id, blackPlayerId: { not: null } },
    orderBy: { boardNumber: "asc" },
    take: 2,
    include: {
      whitePlayer: { select: { name: true } },
      blackPlayer: { select: { name: true } },
    },
  });
  const livePairing = await prisma.pairing.findFirst({
    where: { roundId: round3.id, blackPlayerId: { not: null } },
    orderBy: { boardNumber: "asc" },
    include: {
      whitePlayer: { select: { name: true } },
      blackPlayer: { select: { name: true } },
    },
  });

  let gameCount = 0;
  for (const p of finishedPairings) {
    const bundle = bundleForResult(p.result);
    const resultTag = pgnResultTag(p.result);
    const pgn = buildSingleGamePgn({
      event: tournament.name,
      round: 2,
      board: p.boardNumber,
      white: p.whitePlayer.name,
      black: p.blackPlayer!.name,
      resultTag,
      moves: bundle.moves,
    });
    await prisma.broadcastGame.create({
      data: {
        sourceId: source.id,
        roundId: round2.id,
        pairingId: p.id,
        status: "FINISHED",
        pgn,
        currentFen: bundle.currentFen,
        moveCount: bundle.moveCount,
        whiteClockSec: bundle.whiteClockSec,
        blackClockSec: bundle.blackClockSec,
        resultTag,
        venueBoard: p.boardNumber,
        lastMoveAt: new Date(Date.now() - 1000 * 60 * 60 * 24),
      },
    });
    gameCount++;
  }

  if (livePairing) {
    const bundle = LIVE_OPENING;
    const pgn = buildSingleGamePgn({
      event: tournament.name,
      round: 3,
      board: livePairing.boardNumber,
      white: livePairing.whitePlayer.name,
      black: livePairing.blackPlayer!.name,
      resultTag: "*",
      moves: bundle.moves,
    });
    await prisma.broadcastGame.create({
      data: {
        sourceId: source.id,
        roundId: round3.id,
        pairingId: livePairing.id,
        status: "LIVE",
        pgn,
        currentFen: bundle.currentFen,
        moveCount: bundle.moveCount,
        whiteClockSec: bundle.whiteClockSec,
        blackClockSec: bundle.blackClockSec,
        resultTag: null,
        venueBoard: livePairing.boardNumber,
        lastMoveAt: new Date(Date.now() - 45_000),
      },
    });
    gameCount++;
  }

  ctx.write.log(
    `  Extras: BroadcastSource (ACTIVE, PGN_URL) + ${gameCount} BroadcastGame rows (FINISHED×${finishedPairings.length}, LIVE×${livePairing ? 1 : 0}) on ${name}.`,
  );
}

// ─── 3. RatingList + RatingListEntry ────────────────────────────────────────

async function seedRatingLists(prisma: PrismaClient, ctx: ExtrasSeedContext): Promise<void> {
  // Not tournament-scoped — no cascade from a tournament's removal ever
  // reaches these: `seed/cleanup.ts` deletes the lists of an earlier
  // `npm run seed` by their prefix; offline they are recorded roots.

  // DWZ: pkz/dwzIndex/membershipActive populated, kFactor null — mirrors
  // dwz-parser.ts's field conventions.
  const dwzPlayers = PLAYER_POOL.slice(0, 40);
  const dwzList = await prisma.ratingList.create({
    data: {
      ...(await rootId(ctx.write, "ratingList")),
      type: "DWZ",
      validityPeriod: seedName("DWZ Liste"),
      playerCount: dwzPlayers.length,
    },
  });
  await prisma.ratingListEntry.createMany({
    data: dwzPlayers.map((p, i) => ({
      ratingListId: dwzList.id,
      name: p.name,
      title: p.title ?? null,
      rating: clamp(p.ratingNational, 800, 2400),
      fideId: p.fideId ?? null,
      // "vkz-mglnr" shape (club code - member number), per dwz-parser.ts.
      nationalId: `${(p.club.replace(/[^A-Za-z]/g, "").slice(0, 4) || "SEED").toUpperCase()}-${1000 + i}`,
      birthDate: String(p.birthYear),
      federation: p.federation,
      sex: p.sex,
      club: p.club,
      kFactor: null,
      pkz: `SEEDDWZ${String(i + 1).padStart(4, "0")}`,
      dwzIndex: 20 + (i % 5) * 8,
      // Every 7th entry passive, to exercise the "not the authoritative
      // playing club" branch.
      membershipActive: i % 7 === 6 ? false : true,
    })),
  });

  // FIDE_STANDARD: fideId/kFactor populated, pkz/dwzIndex/membershipActive
  // null — mirrors fide-parser.ts (which never sets those DWZ-only fields).
  const fidePlayers = PLAYER_POOL.slice(40, 80);
  const fideList = await prisma.ratingList.create({
    data: {
      ...(await rootId(ctx.write, "ratingList")),
      type: "FIDE_STANDARD",
      validityPeriod: seedName("FIDE Liste"),
      playerCount: fidePlayers.length,
    },
  });
  await prisma.ratingListEntry.createMany({
    data: fidePlayers.map((p, i) => ({
      ratingListId: fideList.id,
      name: p.name,
      title: p.title ?? null,
      rating: clamp(p.ratingInternational, 1400, 2600),
      fideId: p.fideId ?? `SEEDFIDE${String(1000 + i)}`,
      nationalId: null,
      birthDate: String(p.birthYear),
      federation: p.federation,
      sex: p.sex,
      club: p.club,
      kFactor: p.ratingInternational >= 2400 ? 10 : p.ratingInternational >= 2000 ? 20 : 40,
      pkz: null,
      dwzIndex: null,
      membershipActive: null,
    })),
  });

  ctx.write.log(
    `  Extras: RatingList '${dwzList.validityPeriod}' (${dwzPlayers.length} entries) + '${fideList.validityPeriod}' (${fidePlayers.length} entries).`,
  );
}

// ─── 4. TournamentBackup ────────────────────────────────────────────────────

/**
 * Build the same JSON shape `buildBackupJson` (src/lib/backup.ts) produces,
 * using only fields `backupSchema` (src/lib/validations/backup.ts, pure —
 * no `@/lib/db`) requires or documents. `buildBackupJson` itself imports
 * `@/lib/db` — a second connection pool the seed deliberately avoids (see
 * the `max: 1` comment in seed.ts) — so this reads through the seed's own
 * `prisma` client instead and is validated against the same schema.
 */
async function buildMinimalBackupJson(
  prisma: PrismaClient,
  tournamentId: string,
) {
  const tournament = await prisma.tournament.findUniqueOrThrow({
    where: { id: tournamentId },
  });
  const players = await prisma.player.findMany({
    where: { tournamentId },
    orderBy: { startingRank: "asc" },
  });
  const rounds = await prisma.round.findMany({
    where: { tournamentId },
    orderBy: { roundNumber: "asc" },
    include: { pairings: { orderBy: { boardNumber: "asc" } } },
  });
  const rankByPlayerId = new Map(players.map((p) => [p.id, p.startingRank]));

  const data = {
    version: "1.0",
    exportedAt: new Date().toISOString(),
    tournament: {
      name: tournament.name,
      type: tournament.type,
      status: tournament.status,
      remarks: tournament.remarks,
      organizer: tournament.organizer,
      website: tournament.website,
      email: tournament.email,
      timeControl: tournament.timeControl,
      timeControlType: tournament.timeControlType,
      rounds: tournament.rounds,
      boardCount: tournament.boardCount,
      ratedFide: tournament.ratedFide,
      ratedNational: tournament.ratedNational,
      pointsForBye: tournament.pointsForBye,
      chess960: tournament.chess960,
      chess960Mode: tournament.chess960Mode,
      chess960Sp: tournament.chess960Sp,
    },
    players: players.map((p) => ({
      startingRank: p.startingRank,
      name: p.name,
      title: p.title,
      ratingNational: p.ratingNational,
      ratingInternational: p.ratingInternational,
      fideId: p.fideId,
      nationalId: p.nationalId,
      federation: p.federation,
      sex: p.sex,
      club: p.club,
      active: p.active,
    })),
    rounds: rounds.map((r) => ({
      roundNumber: r.roundNumber,
      status: r.status,
      pairings: r.pairings.map((pr) => ({
        boardNumber: pr.boardNumber,
        whitePlayerRank: rankByPlayerId.get(pr.whitePlayerId) ?? 0,
        blackPlayerRank: pr.blackPlayerId
          ? rankByPlayerId.get(pr.blackPlayerId) ?? null
          : null,
        result: pr.result,
      })),
    })),
  };

  return backupSchema.parse(data);
}

async function seedBackups(prisma: PrismaClient, ctx: ExtrasSeedContext): Promise<void> {
  // Already declares autoBackup: true in the seed but has zero TournamentBackup
  // rows today — the natural home for a demoable restore list.
  const name = seedName("Journey Bundle Showcase");
  const tournamentId = ctx.tournamentId(name);
  if (!tournamentId) {
    ctx.write.log(`  [extras] Skipping TournamentBackup seed: '${name}' not created.`);
    return;
  }
  const tournament = { id: tournamentId };

  const snapshot = await buildMinimalBackupJson(prisma, tournament.id);
  const day = 24 * 60 * 60 * 1000;

  await prisma.tournamentBackup.create({
    data: {
      tournamentId: tournament.id,
      trigger: "PAIRING_GENERATION",
      roundNumber: 1,
      data: snapshot as object,
      createdAt: new Date(Date.now() - 5 * day),
    },
  });
  await prisma.tournamentBackup.create({
    data: {
      tournamentId: tournament.id,
      trigger: "RESULT_OVERRIDDEN",
      roundNumber: 2,
      data: snapshot as object,
      createdAt: new Date(Date.now() - 1 * day),
    },
  });
  await prisma.tournamentBackup.create({
    data: {
      tournamentId: tournament.id,
      trigger: "MANUAL",
      roundNumber: null,
      data: snapshot as object,
      createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    },
  });

  ctx.write.log(
    `  Extras: 3 TournamentBackup rows (PAIRING_GENERATION @5d, RESULT_OVERRIDDEN @1d, MANUAL @2h) on ${name}.`,
  );
}

// ─── 5. heroImageUrl + TournamentImage ──────────────────────────────────────

async function seedPhotos(
  prisma: PrismaClient,
  ctx: ExtrasSeedContext,
): Promise<void> {
  // heroImageUrl: public/ has no chess-tournament photo asset (only PWA
  // icons + framework placeholder SVGs — see module header decision), and
  // external URLs are explicitly disallowed. A data: URI is the one option
  // that is neither an external link nor a broken one: tournament-hero.tsx
  // and the public/landing hero both render it as a plain CSS
  // `background-image: url("...")`, which accepts data: URIs directly.
  const heroTargets: Array<{ name: string; from: string; to: string; label: string }> = [
    { name: seedName("Showcase Open 124p"), from: "#1d4e89", to: "#7ab8e8", label: "Bavarian Open" },
    { name: seedName("Showcase Live R3of7"), from: "#7a1d3f", to: "#e87ab8", label: "Berlin Live" },
    { name: seedName("Showcase KO Done"), from: "#1d7a4e", to: "#7ae8b8", label: "Knockout Finals" },
  ];

  let heroCount = 0;
  for (const target of heroTargets) {
    const tournamentId = ctx.tournamentId(target.name);
    if (!tournamentId) {
      ctx.write.log(`  [extras] heroImageUrl skipped: '${target.name}' not created.`);
      continue;
    }
    const tournament = { id: tournamentId };
    const png = await renderPlaceholderPng({
      width: 960,
      height: 480,
      from: target.from,
      to: target.to,
      label: target.label,
    });
    const jpeg = await sharp(png).jpeg({ quality: 55 }).toBuffer();
    const dataUri = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
    await prisma.tournament.update({
      where: { id: tournament.id },
      data: { heroImageUrl: dataUri },
    });
    heroCount++;
  }

  // TournamentImage: real bytes through the real storage provider + the
  // real `processImage` pipeline (auto-rotate/strip-EXIF/resize/WebP —
  // src/lib/storage/image.ts), so `/api/tournaments/[id]/images/[imageId]/file`
  // serves them exactly like a genuine upload. Separate tournament from the
  // heroImageUrl set above: tournament-hero.tsx prefers an APPROVED BANNER
  // TournamentImage over heroImageUrl, so co-locating both on one tournament
  // would make the heroImageUrl silently unused.
  const galleryName = seedName("Showcase RR Tournament");
  const galleryTournamentId = ctx.tournamentId(galleryName);
  if (!galleryTournamentId) {
    ctx.write.log(`  [extras] TournamentImage skipped: '${galleryName}' not created.`);
  } else {
    const galleryTournament = { id: galleryTournamentId };
    const storage = getStorage();
    const specs: Array<{
      kind: "BANNER" | "GALLERY";
      from: string;
      to: string;
      label: string;
      caption: string;
      uploadedByUserId: string;
      sortOrder: number;
    }> = [
      {
        kind: "BANNER",
        from: "#3a3a3a",
        to: "#9c7a3a",
        label: "Round-Robin Hall",
        caption: "Playing hall, round 3",
        uploadedByUserId: ctx.adminId,
        sortOrder: 0,
      },
      {
        kind: "GALLERY",
        from: "#2a5d3a",
        to: "#7ac97a",
        label: "Award Ceremony",
        caption: "Prize ceremony",
        uploadedByUserId: ctx.arbiterId,
        sortOrder: 0,
      },
    ];

    for (const spec of specs) {
      const sourcePng = await renderPlaceholderPng({
        width: 1600,
        height: 1000,
        from: spec.from,
        to: spec.to,
        label: spec.label,
      });
      const processed = await processImage(sourcePng);

      // create-then-write-then-patch: mirrors src/lib/images/service.ts
      // (the id mints the storage key, so storageKey/thumbKey start empty).
      const created = await prisma.tournamentImage.create({
        data: {
          tournamentId: galleryTournament.id,
          kind: spec.kind,
          status: "APPROVED",
          storageKey: "",
          thumbKey: "",
          contentType: processed.contentType,
          sizeBytes: processed.sizeBytes,
          width: processed.width,
          height: processed.height,
          caption: spec.caption,
          sortOrder: spec.sortOrder,
          uploadedByUserId: spec.uploadedByUserId,
        },
      });
      const keys = imageObjectKeys(galleryTournament.id, created.id);
      await storage.put(keys.full, processed.full, processed.contentType);
      await storage.put(keys.thumb, processed.thumb, processed.contentType);
      await prisma.tournamentImage.update({
        where: { id: created.id },
        data: { storageKey: keys.full, thumbKey: keys.thumb },
      });
    }
  }

  ctx.write.log(
    `  Extras: heroImageUrl set on ${heroCount}/${heroTargets.length} showcase tournaments (data URI); ` +
      `2 TournamentImage rows (BANNER+GALLERY) on ${galleryName}, bytes written via the storage provider.`,
  );
}
