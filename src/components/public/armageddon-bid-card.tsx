"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { clockText, isBidAllowed, parseClock } from "@/lib/knockout/armageddon-bid";
import type { MyBiddingGame } from "@/lib/knockout/armageddon-bids";
import { loadMyBids, sendMyBid } from "./armageddon-bid-api";

const EVERY_MS = 5_000;

/** The visitor's own Armageddon games: bid a time for Black, then who has which colour. Empty for everybody else. */
export function ArmageddonBidCard({ slugOrId }: { slugOrId: string }) {
  const [games, setGames] = useState<MyBiddingGame[]>([]);
  useEffect(() => {
    let gone = false;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const res = await loadMyBids(slugOrId).catch(() => null);
      if (!gone && res?.ok) setGames(res.data.games);
    };
    void load();
    const id = setInterval(() => void load(), EVERY_MS);
    return () => {
      gone = true;
      clearInterval(id);
    };
  }, [slugOrId]);
  return games.map((game) => <BidGame key={game.pairingId} slugOrId={slugOrId} game={game} onChange={setGames} />);
}

function BidGame({ slugOrId, game, onChange }: { slugOrId: string; game: MyBiddingGame; onChange: (games: MyBiddingGame[]) => void }) {
  const t = useTranslations("knockout");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [text, setText] = useState(clockText(game.myBid ?? game.maxSeconds));
  const [working, setWorking] = useState(false);
  const seconds = parseClock(text);
  const valid = seconds !== null && isBidAllowed(seconds, game.maxSeconds);

  async function send() {
    if (seconds === null) return;
    setWorking(true);
    try {
      const res = await sendMyBid(slugOrId, { pairingId: game.pairingId, playerId: game.me.id, seconds });
      if (!res.ok) {
        toast.error(res.error || t("saveFailed"));
        return;
      }
      toast.success(tc("saved"));
      onChange(res.data.games);
      router.refresh();
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="bg-panel" data-testid="armageddon-bid" style={{ padding: "14px 16px", marginBottom: 18, display: "grid", gap: 8, maxWidth: 560 }}>
      <h2 className="bg-h3 acc" style={{ margin: 0 }}>
        {t("bid.title")}: {game.me.name} – {game.opponent}
      </h2>
      {game.outcome ? (
        <div role="status">
          <p style={{ margin: 0, fontWeight: 700 }}>
            {game.outcome.iHaveBlack
              ? t("bid.youBlack", { time: clockText(game.outcome.blackSeconds) })
              : t("bid.youWhite", { time: clockText(game.maxSeconds), black: clockText(game.outcome.blackSeconds) })}
          </p>
          {game.outcome.byLot && <p style={{ margin: "4px 0 0", fontSize: "0.8125rem" }}>{t("bid.lot")}</p>}
        </div>
      ) : (
        <>
          <p style={{ margin: 0, fontSize: "0.8125rem" }}>{t("bid.rule", { max: clockText(game.maxSeconds) })}</p>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "end", gap: 10 }}>
            <div>
              <label htmlFor={id} className="bg-label">
                {t("bid.label")}
              </label>
              <input id={id} className="bg-input" style={{ width: 110 }} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!valid} autoComplete="off" />
            </div>
            <button type="button" className="bg-btn acc" disabled={!valid || working} onClick={() => void send()}>
              {game.myBid === null ? t("bid.send") : t("bid.change")}
            </button>
          </div>
          {!valid && <p role="alert" style={{ margin: 0, fontSize: "0.8125rem" }}>{t("bid.range", { max: clockText(game.maxSeconds) })}</p>}
          <p role="status" style={{ margin: 0, fontSize: "0.8125rem", color: "var(--bg-muted)" }}>
            {game.myBid !== null && `${t("bid.mine", { time: clockText(game.myBid) })} `}
            {game.opponentHasBid ? t("bid.opponentReady") : t("bid.waiting")}
          </p>
        </>
      )}
    </section>
  );
}
