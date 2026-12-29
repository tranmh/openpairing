"use client";

// The chat of an online game: the two players and the arbiters
// (docs/plans/online-play.md). The players are told the arbiters can read it.

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Seat } from "@/lib/online/types";
import { CHAT_MAX_LENGTH, type ChatMessage } from "./online-logic";
import type { Outcome } from "./use-online-game";

export interface GameChatProps {
  messages: ChatMessage[];
  /** Who reads: a player's seat, or an arbiter (the Online tab). */
  seat: Seat | "ARBITER";
  /** A player's view: the opponent's name. */
  opponentName?: string;
  /** An arbiter's view: both players' names. */
  playerNames?: Record<Seat, string>;
  /** Omitted: the chat is read-only (a read-only viewer of the Online tab). */
  onSend?: (text: string) => Promise<Outcome>;
}

export function GameChat({ messages, seat, opponentName, playerNames, onSend }: GameChatProps) {
  const t = useTranslations("online.chat");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLOListElement | null>(null);

  // Keep the newest message in view.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending || !onSend) return;
    setSending(true);
    const r = await onSend(trimmed);
    setSending(false);
    if (r.ok) setText("");
    else toast.error(r.error || t("sendFailed"));
  }

  const senderName = (m: ChatMessage) =>
    m.sender === "ARBITER"
      ? t("arbiter")
      : m.sender === seat
        ? t("you")
        : (playerNames?.[m.sender] ?? opponentName ?? m.sender);

  return (
    <section className="rounded-md border p-3" aria-labelledby="online-chat-heading" data-testid="game-chat">
      <h3 id="online-chat-heading" className="mb-1 text-sm font-semibold">
        {t("title")}
      </h3>
      {seat !== "ARBITER" && (
        <p className="mb-2 text-xs" style={{ color: "var(--bg-muted)" }}>
          {t("arbitersCanRead")}
        </p>
      )}
      <ol
        ref={listRef}
        className="mb-2 max-h-48 min-h-16 list-none space-y-1 overflow-y-auto p-0 text-sm"
        aria-label={t("messages")}
        aria-live="polite"
      >
        {messages.length === 0 && (
          <li className="text-xs" style={{ color: "var(--bg-muted)" }}>
            {t("empty")}
          </li>
        )}
        {messages.map((m) => (
          <li key={m.id} className="break-words">
            <span className={`font-semibold ${m.sender === "ARBITER" ? "text-amber-700 dark:text-amber-400" : ""}`}>
              {senderName(m)}:
            </span>{" "}
            <span>{m.text}</span>
          </li>
        ))}
      </ol>
      {onSend && (
        <form className="flex gap-2" onSubmit={submit}>
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={CHAT_MAX_LENGTH}
            aria-label={t("inputLabel")}
            placeholder={t("placeholder")}
            className="min-w-0 flex-1"
          />
          <Button type="submit" size="sm" disabled={sending || text.trim() === ""} aria-label={t("send")}>
            <Send aria-hidden className="h-4 w-4" />
          </Button>
        </form>
      )}
    </section>
  );
}
