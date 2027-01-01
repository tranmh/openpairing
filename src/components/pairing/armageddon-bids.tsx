"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { clockText, isBidAllowed, parseClock } from "@/lib/knockout/armageddon-bid";
import type { BiddingGame } from "@/lib/knockout/armageddon-bids";
import type { MatchView } from "@/lib/knockout/match-view";
import { sendBid } from "./round-api";

/** The times both players play with once the bidding is over: "White 5:00 · Black 3:40". */
export function BidOutcomeText({ game }: { game: BiddingGame }) {
  const t = useTranslations("knockout");
  if (!game.outcome) return null;
  return <span>{t("bid.times", { white: clockText(game.maxSeconds), black: clockText(game.outcome.blackSeconds) })}</span>;
}

/**
 * The arbiter's side of an Armageddon with bidding: how many have bid, and a
 * dialog to enter the bids (for players who bid at the table) or to have both
 * bid again. An amount stays covered until both are in.
 */
export function ArmageddonBids({ tournamentId, game, match, readOnly }: { tournamentId: string; game: BiddingGame; match: MatchView; readOnly: boolean }) {
  const t = useTranslations("knockout");
  const tc = useTranslations("common");
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const sides = [match.a, match.b].flatMap((s) => (s ? [s] : []));

  async function send(body: Parameters<typeof sendBid>[1]) {
    setWorking(true);
    try {
      const res = await sendBid(tournamentId, body);
      if (!res.ok) toast.error(res.body.error || t("saveFailed"));
      else toast.success(tc("saved"));
      router.refresh();
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setWorking(false);
    }
  }

  const status = game.outcome ? <BidOutcomeText game={game} /> : <span>{t("bid.count", { count: game.placedBy.length })}</span>;
  if (readOnly) return status;
  return (
    <>
      {status}
      <Dialog>
        <DialogTrigger className="bg-btn ghost sm print:hidden">{t("bid.open")}</DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("bid.title")}</DialogTitle>
            <DialogDescription>{t("bid.rule", { max: clockText(game.maxSeconds) })}</DialogDescription>
          </DialogHeader>
          <div style={{ display: "grid", gap: 12 }}>
            {game.outcome ? (
              <>
                {game.outcome.bids.map((b) => (
                  <p key={b.playerId} style={{ margin: 0 }}>
                    {sides.find((s) => s.id === b.playerId)?.name}: <strong>{clockText(b.seconds)}</strong>
                    {b.playerId === game.outcome!.blackPlayerId && ` – ${tc("black")}`}
                  </p>
                ))}
                {game.outcome.byLot && <p style={{ margin: 0, fontSize: "0.8125rem" }}>{t("bid.lot")}</p>}
              </>
            ) : (
              sides.map((s) => (
                <BidField
                  key={s.id}
                  name={s.name}
                  placed={game.placedBy.includes(s.id)}
                  maxSeconds={game.maxSeconds}
                  working={working}
                  onSend={(seconds) => void send({ pairingId: game.pairingId, playerId: s.id, seconds })}
                />
              ))
            )}
            {game.placedBy.length > 0 && (
              <button
                type="button"
                className="bg-btn ghost sm"
                style={{ justifySelf: "start" }}
                disabled={working}
                onClick={() => void send({ pairingId: game.pairingId, clear: true })}
              >
                {t("bid.again")}
              </button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function BidField({ name, placed, maxSeconds, working, onSend }: { name: string; placed: boolean; maxSeconds: number; working: boolean; onSend: (seconds: number) => void }) {
  const t = useTranslations("knockout");
  const id = useId();
  const [text, setText] = useState("");
  const seconds = parseClock(text);
  const valid = seconds !== null && isBidAllowed(seconds, maxSeconds);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSend(seconds);
        setText("");
      }}
    >
      <label htmlFor={id} className="bg-label">
        {name}
        {placed && ` – ${t("bid.placed")}`}
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <input id={id} className="bg-input" style={{ width: 110 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={clockText(maxSeconds)} autoComplete="off" aria-invalid={text !== "" && !valid} />
        <button type="submit" className="bg-btn acc sm" disabled={!valid || working}>
          {placed ? t("bid.change") : t("bid.send")}
        </button>
      </div>
    </form>
  );
}
