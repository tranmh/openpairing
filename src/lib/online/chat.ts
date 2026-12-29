// Online play (docs/plans/online-play.md): the chat of a game — the two
// players and the arbiters only; the tournament can turn it off. Deleted with
// the game (and so with the tournament).

import { db } from "@/lib/db";
import { CHAT_MAX_LENGTH } from "@/lib/validations/online";
import { publishChat } from "./hub";
import type { OnlineChatView, Seat } from "./types";

export type ChatSender = Seat | "ARBITER";

export type ChatRefusal = "GAME_GONE" | "CHAT_OFF" | "CHAT_EMPTY" | "CHAT_TOO_LONG";
export type PostChatResult = { ok: true; message: OnlineChatView } | { ok: false; code: ChatRefusal };

function toChatView(row: { id: string; sender: string; text: string; createdAt: Date }): OnlineChatView {
  return { id: row.id, sender: row.sender as ChatSender, text: row.text, createdAt: row.createdAt.toISOString() };
}

const CHAT_SELECT = { id: true, sender: true, text: true, createdAt: true } as const;

/** Every message of the game, oldest first. */
export async function listChat(gameId: string): Promise<OnlineChatView[]> {
  const rows = await db.onlineChatMessage.findMany({
    where: { gameId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: CHAT_SELECT,
  });
  return rows.map(toChatView);
}

/**
 * Posts a message (trimmed, 1..500 characters). Refused when the game is
 * gone or the tournament's chat is off. `userId` = the arbiter who wrote it.
 */
export async function postChat(input: {
  gameId: string;
  sender: ChatSender;
  text: string;
  userId?: string | null;
}): Promise<PostChatResult> {
  const text = input.text.trim();
  if (text.length === 0) return { ok: false, code: "CHAT_EMPTY" };
  if (text.length > CHAT_MAX_LENGTH) return { ok: false, code: "CHAT_TOO_LONG" };

  const game = await db.onlineGame.findUnique({
    where: { id: input.gameId },
    select: { tournamentId: true, tournament: { select: { onlineChatEnabled: true } } },
  });
  if (!game) return { ok: false, code: "GAME_GONE" };
  if (!game.tournament.onlineChatEnabled) return { ok: false, code: "CHAT_OFF" };

  const row = await db.onlineChatMessage.create({
    data: {
      gameId: input.gameId,
      sender: input.sender,
      userId: input.sender === "ARBITER" ? (input.userId ?? null) : null,
      text,
    },
    select: CHAT_SELECT,
  });
  const message = toChatView(row);
  publishChat(input.gameId, message, game.tournamentId);
  return { ok: true, message };
}
