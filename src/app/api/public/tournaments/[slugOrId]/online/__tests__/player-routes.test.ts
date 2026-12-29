/**
 * The player routes of online play (docs/plans/online-play.md, "HTTP
 * contract"): tournament and game resolution (404), the seat (403 NO_SEAT),
 * the refusals (409 with their code), validation (400), the chat switch and
 * rate limit, the PGN, and the player stream.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gameRow } from "@/lib/online/__tests__/game-row";
import type { GameRow } from "@/lib/online/store";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number; headers?: Record<string, string> }) => ({
      body,
      status: init?.status ?? 200,
      headers: init?.headers,
    })),
  },
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/db", () => ({ db: {} }));

const tournament = { id: "t1", onlinePlay: true };
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: vi.fn(async () => tournament),
}));
vi.mock("@/lib/api-token/session", () => ({
  resolveApiSession: vi.fn(async () => ({ kind: "anonymous" })),
}));
vi.mock("@/lib/online/visitor", () => ({
  resolveVisitorPlayerIds: vi.fn(async () => new Set(["pw"])),
  // Finding 91: the stream reads the identity once and re-checks it later (online/seat-watch.ts).
  readVisitorIdentity: vi.fn(async () => ({ email: null, walkIn: null, slip: null, userIds: [] })),
  playerIdsOfIdentity: vi.fn(async () => new Set(["pw"])),
}));
vi.mock("@/lib/online/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/online/store")>()),
  loadGame: vi.fn(),
}));
vi.mock("@/lib/online/play", () => ({ playMove: vi.fn(), playAction: vi.fn() }));
vi.mock("@/lib/online/chat", () => ({ listChat: vi.fn(async () => []), postChat: vi.fn() }));
vi.mock("@/lib/online/archive", () => ({ listPlayerGames: vi.fn(async () => []) }));
vi.mock("@/lib/rate-limit", () => ({ consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })) }));

import { resolveApiSession } from "@/lib/api-token/session";
import { listPlayerGames } from "@/lib/online/archive";
import { listChat, postChat } from "@/lib/online/chat";
import { publishGame } from "@/lib/online/hub";
import { playAction, playMove } from "@/lib/online/play";
import { loadGame, toView } from "@/lib/online/store";
import { ONLINE_REFUSALS } from "@/lib/online/decide";
import { resolveVisitorPlayerIds } from "@/lib/online/visitor";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { consumeRateLimit } from "@/lib/rate-limit";
import { GET as getMine } from "../mine/route";
import { GET as getGame } from "../games/[gameId]/route";
import { POST as postMove } from "../games/[gameId]/move/route";
import { POST as postAction } from "../games/[gameId]/action/route";
import { GET as getChat, POST as postChatRoute } from "../games/[gameId]/chat/route";
import { GET as getPgn } from "../games/[gameId]/pgn/route";
import { GET as getStream } from "../games/[gameId]/stream/route";

type Res = { status: number; body: Record<string, unknown> };
type Handler = (request: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

const params = { slugOrId: "open", gameId: "g1" };
const call = (handler: unknown, body?: unknown, signal?: AbortSignal) =>
  (handler as Handler)({ json: async () => body, signal } as unknown as Request, {
    params: Promise.resolve(params),
  }) as unknown as Promise<Res>;

const view = { id: "g1", version: 1 };
let row: GameRow;

beforeEach(() => {
  vi.clearAllMocks();
  row = gameRow();
  vi.mocked(loadGame).mockImplementation(async () => row);
  vi.mocked(resolvePublicTournamentForApi).mockResolvedValue(tournament as never);
  vi.mocked(resolveVisitorPlayerIds).mockResolvedValue(new Set(["pw"]));
});

describe("tournament and game resolution", () => {
  it("404 when the tournament is missing or online play is off", async () => {
    vi.mocked(resolvePublicTournamentForApi).mockResolvedValueOnce(null);
    expect((await call(getGame)).status).toBe(404);
    vi.mocked(resolvePublicTournamentForApi).mockResolvedValueOnce({ id: "t1", onlinePlay: false } as never);
    expect((await call(getMine)).status).toBe(404);
  });

  it("404 for a game of another tournament or a missing game", async () => {
    row = gameRow({ tournamentId: "other" });
    expect((await call(getGame)).status).toBe(404);
    vi.mocked(loadGame).mockResolvedValueOnce(null);
    expect((await call(postMove, { uci: "e2e4" })).status).toBe(404);
    expect(playMove).not.toHaveBeenCalled();
  });

  it("a refused API token answers its own status", async () => {
    vi.mocked(resolveApiSession).mockResolvedValueOnce({ kind: "denied", status: 401, errorKey: "apiTokenInvalid" });
    const res = await call(getGame);
    expect(res).toMatchObject({ status: 401, body: { error: "apiTokenInvalid" } });
  });

  it("passes the signed-in user to the visitor resolution", async () => {
    vi.mocked(resolveApiSession).mockResolvedValueOnce({
      kind: "session",
      session: { user: { id: "u7" } } as never,
      authKind: "cookie",
    });
    await call(getGame);
    expect(resolveVisitorPlayerIds).toHaveBeenCalledWith("t1", "u7");
  });
});

describe("GET mine", () => {
  it("lists the visitor's games", async () => {
    vi.mocked(listPlayerGames).mockResolvedValueOnce([{ id: "g1" }] as never);
    const res = await call(getMine);
    expect(res).toMatchObject({ status: 200, body: { games: [{ id: "g1" }] } });
    expect(listPlayerGames).toHaveBeenCalledWith("t1", new Set(["pw"]));
  });
});

describe("GET game", () => {
  it("answers the view, the seat and the chat switch", async () => {
    const res = await call(getGame);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ seat: "WHITE", chatEnabled: true, game: { id: "g1", white: "White, Wanda" } });
  });

  it("a visitor without a seat: 403 NO_SEAT while running, the game once it is over", async () => {
    vi.mocked(resolveVisitorPlayerIds).mockResolvedValue(new Set());
    expect(await call(getGame)).toMatchObject({ status: 403, body: { code: "NO_SEAT", error: "errors.NO_SEAT" } });
    row = gameRow({ status: "FINISHED", result: "DRAW" });
    expect(await call(getGame)).toMatchObject({ status: 200, body: { seat: null } });
  });
});

describe("POST move / action", () => {
  it("plays the visitor's move", async () => {
    vi.mocked(playMove).mockResolvedValueOnce({ ok: true, view: view as never });
    const res = await call(postMove, { uci: "e2e4" });
    expect(res).toMatchObject({ status: 200, body: { game: view } });
    expect(playMove).toHaveBeenCalledWith("g1", "WHITE", "e2e4", expect.any(Date));
  });

  it("the black player moves as BLACK", async () => {
    vi.mocked(resolveVisitorPlayerIds).mockResolvedValue(new Set(["pb"]));
    vi.mocked(playMove).mockResolvedValueOnce({ ok: true, view: view as never });
    await call(postMove, { uci: "e7e5" });
    expect(playMove).toHaveBeenCalledWith("g1", "BLACK", "e7e5", expect.any(Date));
  });

  it("403 NO_SEAT before reading the body", async () => {
    vi.mocked(resolveVisitorPlayerIds).mockResolvedValue(new Set());
    expect(await call(postMove, { uci: "nonsense" })).toMatchObject({ status: 403, body: { code: "NO_SEAT" } });
    expect(await call(postAction, { action: "resign" })).toMatchObject({ status: 403, body: { code: "NO_SEAT" } });
  });

  it("400 for a malformed move or action", async () => {
    expect((await call(postMove, { uci: "e2" })).status).toBe(400);
    expect((await call(postAction, { action: "flip-board" })).status).toBe(400);
    expect(playMove).not.toHaveBeenCalled();
    expect(playAction).not.toHaveBeenCalled();
  });

  it.each([...ONLINE_REFUSALS, "GAME_GONE"] as const)("refusal %s → 409 with its code", async (code) => {
    vi.mocked(playMove).mockResolvedValueOnce({ ok: false, code });
    expect(await call(postMove, { uci: "e2e4" })).toMatchObject({
      status: 409,
      body: { code, error: `errors.${code}` },
    });
    vi.mocked(playAction).mockResolvedValueOnce({ ok: false, code });
    expect(await call(postAction, { action: "offer-draw" })).toMatchObject({ status: 409, body: { code } });
  });

  it("runs the action of the visitor's seat", async () => {
    vi.mocked(playAction).mockResolvedValueOnce({ ok: true, view: view as never });
    expect(await call(postAction, { action: "resign" })).toMatchObject({ status: 200, body: { game: view } });
    expect(playAction).toHaveBeenCalledWith("g1", "WHITE", "resign", expect.any(Date));
  });
});

describe("chat", () => {
  it("lists and posts for a seat", async () => {
    vi.mocked(listChat).mockResolvedValueOnce([{ id: "m1" }] as never);
    expect(await call(getChat)).toMatchObject({ status: 200, body: { messages: [{ id: "m1" }] } });
    vi.mocked(postChat).mockResolvedValueOnce({ ok: true, message: { id: "m2" } as never });
    expect(await call(postChatRoute, { text: " hi " })).toMatchObject({ status: 201, body: { message: { id: "m2" } } });
    expect(postChat).toHaveBeenCalledWith({ gameId: "g1", sender: "WHITE", text: "hi" });
    expect(consumeRateLimit).toHaveBeenCalledWith("online-chat:g1:WHITE", 20, 60_000);
  });

  it("needs a seat, even once the game is over", async () => {
    vi.mocked(resolveVisitorPlayerIds).mockResolvedValue(new Set());
    row = gameRow({ status: "FINISHED" });
    expect(await call(getChat)).toMatchObject({ status: 403, body: { code: "NO_SEAT" } });
    expect(await call(postChatRoute, { text: "hi" })).toMatchObject({ status: 403, body: { code: "NO_SEAT" } });
  });

  it("409 CHAT_OFF when the tournament turned the chat off", async () => {
    row = gameRow({ tournament: { ...gameRow().tournament, onlineChatEnabled: false } });
    expect(await call(getChat)).toMatchObject({ status: 409, body: { code: "CHAT_OFF" } });
    expect(await call(postChatRoute, { text: "hi" })).toMatchObject({ status: 409, body: { code: "CHAT_OFF" } });
    expect(postChat).not.toHaveBeenCalled();
  });

  it("429 past the rate limit, 400 for an empty text, 409 for a refusal of the writer", async () => {
    vi.mocked(consumeRateLimit).mockResolvedValueOnce({ allowed: false, retryAfterMs: 30_000 });
    expect((await call(postChatRoute, { text: "hi" })).status).toBe(429);
    expect((await call(postChatRoute, { text: "   " })).status).toBe(400);
    vi.mocked(postChat).mockResolvedValueOnce({ ok: false, code: "GAME_GONE" });
    expect(await call(postChatRoute, { text: "hi" })).toMatchObject({ status: 409, body: { code: "GAME_GONE" } });
  });
});

describe("GET pgn", () => {
  it("serves the PGN to a seat", async () => {
    const res = (await call(getPgn)) as unknown as Response;
    expect(res.headers.get("Content-Type")).toBe("application/x-chess-pgn; charset=utf-8");
    expect(await res.text()).toContain('[White "White, Wanda"]');
  });

  it("to anyone once the game is over, never while it runs", async () => {
    vi.mocked(resolveVisitorPlayerIds).mockResolvedValue(new Set());
    expect(await call(getPgn)).toMatchObject({ status: 403, body: { code: "NO_SEAT" } });
    row = gameRow({ status: "ABORTED" });
    expect(((await call(getPgn)) as unknown as Response).status).toBe(200);
  });
});

describe("GET stream", () => {
  const decoder = new TextDecoder();
  afterEach(() => vi.useRealTimers());

  async function next(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
    const { value } = await reader.read();
    return decoder.decode(value);
  }

  it("needs a seat", async () => {
    vi.mocked(resolveVisitorPlayerIds).mockResolvedValue(new Set());
    row = gameRow({ status: "FINISHED" });
    expect(await call(getStream)).toMatchObject({ status: 403, body: { code: "NO_SEAT" } });
  });

  it("sends the game, then presence; forwards hub events; heartbeats; leaves on abort", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const res = (await call(getStream, undefined, controller.signal)) as unknown as Response;
    expect(res.headers.get("Content-Type")).toBe("text/event-stream");
    const reader = res.body!.getReader();

    const first = await next(reader);
    expect(first.startsWith("event: game\n")).toBe(true);
    expect(JSON.parse(first.split("data: ")[1])).toMatchObject({ id: "g1", version: 0 });
    expect(await next(reader)).toBe('event: presence\ndata: {"WHITE":true,"BLACK":false}\n\n');

    publishGame(toView(gameRow({ version: 5 }), new Date()), "t1");
    expect(await next(reader)).toContain('"version":5');

    vi.advanceTimersByTime(25_000);
    expect(await next(reader)).toBe(": ping\n\n");

    controller.abort();
    expect((await reader.read()).done).toBe(true);
    // The player's presence ended with the stream.
    const { presenceOf } = await import("@/lib/online/hub");
    expect(presenceOf("g1")).toEqual({ WHITE: false, BLACK: false });
    expect(vi.getTimerCount()).toBe(0);
  });
});
