/**
 * Score sheets in the database (docs/plans/score-sheets-dwz-surveys-readability.md).
 * A sheet belongs to one player of one game. It is public from the player's
 * confirmation until they take it back, and never touches the official result.
 */
import { ChildNode, defaultGame, emptyHeaders, makePgn, type PgnNodeData } from "chessops/pgn";
import { INITIAL_FEN } from "chessops/fen";
import { z } from "zod";
import { db } from "@/lib/db";
import { getStorage } from "@/lib/storage";
import { processImage } from "@/lib/storage/image";
import { gameOfSheet, loadSheetGames, type SheetGame } from "./games";
import { checkSheet, entriesSchema, LETTERS, RESULT_TAGS, type Letters, type ResultTag, type SheetEntry } from "./notation";

export const MAX_PHOTOS = 10;

export const sheetSchema = z.object({
  playerId: z.string().min(1),
  gameNo: z.number().int().min(1).max(20),
  letters: z.enum(LETTERS),
  entries: entriesSchema,
  resultTag: z.enum(RESULT_TAGS).nullable(),
  /** The player confirms the game: from now on it is public. */
  publish: z.boolean(),
});
export type SheetInput = z.infer<typeof sheetSchema>;

export interface StoredSheet {
  id: string;
  letters: Letters;
  entries: SheetEntry[];
  resultTag: ResultTag | null;
  published: boolean;
  photos: string[];
}

export interface OwnSheet {
  playerId: string;
  game: SheetGame;
  sheet: StoredSheet | null;
}

const WITH_PHOTOS = { photos: { orderBy: { createdAt: "asc" }, select: { id: true } } } as const;
const stored = (row: { id: string; letters: string; moves: unknown; resultTag: string | null; publishedAt: Date | null; photos: { id: string }[] }): StoredSheet => ({
  id: row.id,
  letters: row.letters === "en" ? "en" : "de",
  entries: entriesSchema.safeParse(row.moves).data ?? [],
  resultTag: RESULT_TAGS.find((r) => r === row.resultTag) ?? null,
  published: row.publishedAt !== null,
  photos: row.photos.map((p) => p.id),
});

/** The games of these players, the last round first, with their own sheets only. */
export async function loadOwnSheets(tournamentId: string, players: ReadonlySet<string>): Promise<OwnSheet[]> {
  if (players.size === 0) return [];
  const [games, rows] = await Promise.all([
    loadSheetGames(tournamentId, { players: [...players], publicView: true }),
    db.scoreSheet.findMany({ where: { tournamentId, playerId: { in: [...players] } }, include: WITH_PHOTOS }),
  ]);
  const found = rows.map((row) => ({ row, game: gameOfSheet(games, row) }));
  return games
    .flatMap((game) =>
      [game.white.id, game.black.id]
        .filter((id) => players.has(id))
        .map((playerId) => {
          const sheet = found.find((f) => f.game === game && f.row.playerId === playerId);
          return { playerId, game, sheet: sheet ? stored(sheet.row) : null };
        }),
    )
    .reverse();
}

async function ownGame(tournamentId: string, players: ReadonlySet<string>, key: { gameId: string; gameNo: number; playerId: string }): Promise<OwnSheet | null> {
  if (!players.has(key.playerId)) return null;
  return (await loadOwnSheets(tournamentId, new Set([key.playerId]))).find((s) => s.game.id === key.gameId && s.game.no === key.gameNo) ?? null;
}

const dateTag = (d: Date) => `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${String(d.getUTCDate()).padStart(2, "0")}`;

export function sheetPgn(game: SheetGame, moves: readonly { san: string }[], result: ResultTag | null, event: { name: string; date: Date | null }): string {
  const pgn = defaultGame<PgnNodeData>(emptyHeaders);
  const set = (key: string, value: string) => pgn.headers.set(key, value);
  set("Event", event.name);
  set("Site", "?");
  set("Date", event.date ? dateTag(event.date) : "????.??.??");
  set("Round", `${game.round}.${game.board}${game.several ? `.${game.no}` : ""}`);
  set("White", game.white.name);
  set("Black", game.black.name);
  set("Result", result ?? "*");
  if (game.startFen && game.startFen !== INITIAL_FEN) {
    set("Variant", "Chess960");
    set("SetUp", "1");
    set("FEN", game.startFen);
  }
  let node: { children: ChildNode<PgnNodeData>[] } = pgn.moves;
  for (const { san } of moves) {
    const child = new ChildNode<PgnNodeData>({ san });
    node.children.push(child);
    node = child;
  }
  return makePgn(pgn);
}

export type SaveOutcome = { ok: true; sheet: OwnSheet } | { ok: false; reason: "notYours" | "unsettled" | "noPosition" };

/** Saves a sheet; whatever is saved without `publish` is not public (any more). */
export async function saveSheet(tournamentId: string, players: ReadonlySet<string>, gameId: string, input: SheetInput): Promise<SaveOutcome> {
  const own = await ownGame(tournamentId, players, { gameId, ...input });
  if (!own) return { ok: false, reason: "notYours" };
  const { game } = own;
  let published: { publishedAt: Date | null; pgn: string | null } = { publishedAt: null, pgn: null };
  if (input.publish) {
    if (!game.startFen) return { ok: false, reason: "noPosition" };
    const checked = checkSheet(game.startFen, input.entries, input.letters);
    if (!checked.complete) return { ok: false, reason: "unsettled" };
    const [tournament, schedule] = await Promise.all([
      db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { name: true, dateFrom: true } }),
      db.roundSchedule.findFirst({ where: { tournamentId, roundNumber: game.round }, select: { dateTime: true } }),
    ]);
    published = { publishedAt: new Date(), pgn: sheetPgn(game, checked.moves, input.resultTag ?? game.official, { name: tournament.name, date: schedule?.dateTime ?? tournament.dateFrom }) };
  }
  const data = { letters: input.letters, moves: input.entries, resultTag: input.resultTag, ...published };
  const row = own.sheet
    ? await db.scoreSheet.update({ where: { id: own.sheet.id }, data, include: WITH_PHOTOS })
    : await db.scoreSheet.upsert({
        where: { playerId_gameId_gameNo: { playerId: input.playerId, gameId: game.id, gameNo: game.no } },
        create: { tournamentId, playerId: input.playerId, gameId: game.id, gameNo: game.no, roundNumber: game.round, ...data },
        update: data,
        include: WITH_PHOTOS,
      });
  return { ok: true, sheet: { ...own, sheet: stored(row) } };
}

export type PhotoOutcome = { ok: true; sheet: OwnSheet } | { ok: false; reason: "notYours" | "full" };

/** One more page. The picture is written without its metadata (place, device). */
export async function addPhoto(tournamentId: string, players: ReadonlySet<string>, key: { gameId: string; gameNo: number; playerId: string }, file: Buffer): Promise<PhotoOutcome> {
  const own = await ownGame(tournamentId, players, key);
  if (!own) return { ok: false, reason: "notYours" };
  if ((own.sheet?.photos.length ?? 0) >= MAX_PHOTOS) return { ok: false, reason: "full" };
  const image = await processImage(file);
  const sheetId =
    own.sheet?.id ??
    (
      await db.scoreSheet.upsert({
        where: { playerId_gameId_gameNo: key },
        create: { tournamentId, ...key, roundNumber: own.game.round },
        update: {},
        select: { id: true },
      })
    ).id;
  const storageKey = `tournaments/${tournamentId}/score-sheets/${sheetId}/${crypto.randomUUID()}.webp`;
  await getStorage().put(storageKey, image.full, image.contentType);
  try {
    await db.scoreSheetPhoto.create({ data: { scoreSheetId: sheetId, storageKey } });
  } catch (err) {
    await getStorage().delete(storageKey).catch(() => undefined);
    throw err;
  }
  return { ok: true, sheet: (await ownGame(tournamentId, players, key))! };
}

/** A photo for the player it belongs to, or (`players` null) for the arbiter. */
export async function findPhoto(tournamentId: string, photoId: string, players: ReadonlySet<string> | null): Promise<{ id: string; storageKey: string } | null> {
  const photo = await db.scoreSheetPhoto.findFirst({ where: { id: photoId, scoreSheet: { tournamentId } }, select: { id: true, storageKey: true, scoreSheet: { select: { playerId: true } } } });
  return photo && (players === null || players.has(photo.scoreSheet.playerId)) ? { id: photo.id, storageKey: photo.storageKey } : null;
}

/** The file first: a row without a file can be deleted again, a file without a row is found by nobody. */
export async function deletePhoto(photo: { id: string; storageKey: string }): Promise<void> {
  await getStorage().delete(photo.storageKey);
  await db.scoreSheetPhoto.deleteMany({ where: { id: photo.id } });
}

export async function photosOf(sheetId: string): Promise<Buffer[]> {
  const rows = await db.scoreSheetPhoto.findMany({ where: { scoreSheetId: sheetId }, orderBy: { createdAt: "asc" }, select: { storageKey: true } });
  const files = await Promise.all(rows.map((r) => getStorage().get(r.storageKey)));
  return files.flatMap((f) => (f ? [Buffer.from(f.body)] : []));
}

/** Deleted players: their sheets and photos go too. */
export async function deleteSheetsOf(tournamentId: string, playerIds: readonly string[] | "all"): Promise<void> {
  const rows = await db.scoreSheet.findMany({ where: { tournamentId, ...(playerIds === "all" ? {} : { playerId: { in: [...playerIds] } }) }, select: { id: true } });
  for (const { id } of rows) await getStorage().deletePrefix(`tournaments/${tournamentId}/score-sheets/${id}/`).catch(() => undefined);
  if (rows.length > 0) await db.scoreSheet.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
}

export interface PublishedGame {
  id: string;
  /** The Pairing or BoardPairing, and the players in it. */
  gameId: string;
  whiteId: string;
  blackId: string;
  round: number;
  board: number;
  no: number | null;
  white: string;
  black: string;
  resultTag: ResultTag | null;
  official: ResultTag | null;
  /** What the sheet says is not the official result. */
  differs: boolean;
  pgn: string;
}

/** The confirmed games. Both players confirmed one: the sheet confirmed last. */
export async function loadPublishedGames(tournamentId: string, round?: number): Promise<PublishedGame[]> {
  const rows = await db.scoreSheet.findMany({ where: { tournamentId, publishedAt: { not: null }, ...(round ? { roundNumber: round } : {}) }, orderBy: { publishedAt: "desc" } });
  if (rows.length === 0) return [];
  const games = await loadSheetGames(tournamentId, { rounds: [...new Set(rows.map((r) => r.roundNumber))], publicView: true });
  const seen = new Set<SheetGame>();
  return rows
    .flatMap((row): PublishedGame[] => {
      const game = gameOfSheet(games, row);
      if (!game || seen.has(game) || !row.pgn) return [];
      seen.add(game);
      const resultTag = RESULT_TAGS.find((r) => r === row.resultTag) ?? game.official;
      return [{ id: row.id, gameId: game.id, whiteId: game.white.id, blackId: game.black.id, round: game.round, board: game.board, no: game.several ? game.no : null, white: game.white.name, black: game.black.name, resultTag, official: game.official, differs: game.official !== null && resultTag !== game.official, pgn: row.pgn }];
    })
    .sort((a, b) => a.round - b.round || a.board - b.board || (a.no ?? 0) - (b.no ?? 0));
}

export const hasPublishedGames = async (tournamentId: string): Promise<boolean> => (await db.scoreSheet.count({ where: { tournamentId, publishedAt: { not: null } } })) > 0;

export interface ArbiterSheet {
  id: string;
  player: string | null;
  round: number;
  /** Null: the game is gone. */
  game: { board: number; no: number | null; white: string; black: string; official: ResultTag | null } | null;
  resultTag: ResultTag | null;
  differs: boolean;
  published: boolean;
  moves: number;
  pgn: string | null;
  photos: string[];
}

/** Every sheet, for the arbiter. */
export async function loadArbiterSheets(tournamentId: string): Promise<ArbiterSheet[]> {
  const rows = await db.scoreSheet.findMany({ where: { tournamentId }, include: WITH_PHOTOS, orderBy: { createdAt: "asc" } });
  if (rows.length === 0) return [];
  const [games, players] = await Promise.all([
    loadSheetGames(tournamentId, { rounds: [...new Set(rows.map((r) => r.roundNumber))], publicView: false }),
    db.player.findMany({ where: { tournamentId, id: { in: rows.map((r) => r.playerId) } }, select: { id: true, name: true } }),
  ]);
  return rows
    .map((row): ArbiterSheet => {
      const game = gameOfSheet(games, row);
      const sheet = stored(row);
      return {
        id: row.id, player: players.find((p) => p.id === row.playerId)?.name ?? null, round: game?.round ?? row.roundNumber,
        game: game && { board: game.board, no: game.several ? game.no : null, white: game.white.name, black: game.black.name, official: game.official },
        resultTag: sheet.resultTag, differs: !!game?.official && sheet.resultTag !== null && sheet.resultTag !== game.official,
        published: sheet.published, moves: sheet.entries.length, pgn: row.pgn, photos: sheet.photos,
      };
    })
    .sort((a, b) => a.round - b.round || (a.game?.board ?? 999) - (b.game?.board ?? 999));
}
