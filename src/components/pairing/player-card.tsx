"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { IdCard } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { buildKoRoundLabel } from "@/lib/knockout";
import { getResultLabel } from "@/lib/pairing/result-display";
import type { PlayerCard } from "@/lib/player-card";
import { useFormat } from "@/i18n/use-format";
import { loadPlayerCard } from "./round-api";

const OpenCard = createContext<((playerId: string) => void) | null>(null);

/**
 * Around the pairing views: a click on a name opens the player's card beside
 * the entry (over it on a phone). Nothing of the page behind it changes.
 */
export function PlayerCardScope({ tournamentId, children }: { tournamentId: string; children: ReactNode }) {
  const [playerId, setPlayerId] = useState<string | null>(null);
  return (
    <OpenCard.Provider value={setPlayerId}>
      {children}
      <Sheet open={playerId !== null} onOpenChange={(open) => !open && setPlayerId(null)}>
        <SheetContent className="player-card w-full overflow-y-auto p-5 sm:max-w-md data-[side=right]:w-full data-[side=right]:sm:max-w-md">
          {playerId !== null && <Card key={playerId} tournamentId={tournamentId} playerId={playerId} />}
        </SheetContent>
      </Sheet>
    </OpenCard.Provider>
  );
}

/** A player's name; inside a `PlayerCardScope` a button that opens the card, elsewhere just the name. */
export function PlayerName({ id, name }: { id: string | undefined; name: string }) {
  const open = useContext(OpenCard);
  const t = useTranslations("playerCard");
  if (!open || !id) return <>{name}</>;
  return (
    <button type="button" className="player-name" title={`${t("title")}: ${name}`} onClick={() => open(id)}>
      {name}
    </button>
  );
}

/** The card where a menu stands in the name's place: a small button beside it. */
export function PlayerCardButton({ id, name }: { id: string; name: string }) {
  const open = useContext(OpenCard);
  const t = useTranslations("playerCard");
  if (!open) return null;
  return (
    <button type="button" className="bg-btn ghost sm print:hidden" aria-label={`${t("title")}: ${name}`} title={`${t("title")}: ${name}`} onClick={() => open(id)}>
      <IdCard className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

function Card({ tournamentId, playerId }: { tournamentId: string; playerId: string }) {
  const t = useTranslations("playerCard");
  const tt = useTranslations("team");
  const tpl = useTranslations("player");
  const tk = useTranslations("knockout");
  const tc = useTranslations("common");
  const tp = useTranslations("pairing");
  const format = useFormat();
  const [card, setCard] = useState<PlayerCard | "failed" | null>(null);
  useEffect(() => {
    let gone = false;
    loadPlayerCard(tournamentId, playerId)
      .then((res) => !gone && setCard(res.ok ? res.data.card : "failed"))
      .catch(() => !gone && setCard("failed"));
    return () => {
      gone = true;
    };
  }, [tournamentId, playerId]);

  if (card === null || card === "failed") {
    return (
      <SheetHeader>
        <SheetTitle>{t("title")}</SheetTitle>
        <SheetDescription role="status">{card === null ? tc("loading") : tc("error")}</SheetDescription>
      </SheetHeader>
    );
  }
  const facts = [
    { label: tc("club"), value: card.club },
    { label: tt("team"), value: card.team },
    { label: "DWZ", value: card.ratingNational || null },
    { label: "Elo", value: card.ratingInternational || null },
  ].filter((f) => f.value !== null && f.value !== "");
  return (
    <>
      <SheetHeader style={{ paddingInlineEnd: 32 }}>
        <SheetTitle>{[card.title, card.name].filter(Boolean).join(" ")}</SheetTitle>
        <SheetDescription>{`${tc("score")}: ${format.score(card.points)}`}</SheetDescription>
      </SheetHeader>
      <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 14px", margin: 0 }}>
        {facts.map((f) => (
          <div key={f.label} style={{ display: "contents" }}>
            <dt style={{ color: "var(--bg-muted)" }}>{f.label}</dt>
            <dd style={{ margin: 0 }}>{f.value}</dd>
          </div>
        ))}
      </dl>
      {card.games.length === 0 ? (
        <p style={{ color: "var(--bg-muted)" }}>{t("noGames")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="bg-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th scope="col">{tc("round")}</th>
                <th scope="col">{tp("bd")}</th>
                <th scope="col">{tpl("opponent")}</th>
                <th scope="col">{tpl("color")}</th>
                <th scope="col" className="center">{tc("result")}</th>
              </tr>
            </thead>
            <tbody>
              {card.games.map((g) => (
                <tr key={g.id}>
                  <td>{g.bracket ? buildKoRoundLabel(g.bracket, card.koTotalRounds ?? (g.bracket.koRoundIndex ?? 0) + 1, tk, card.double) : g.roundNumber}</td>
                  <td className="num">{g.colour === null ? "–" : g.board}</td>
                  <td style={{ overflowWrap: "anywhere" }}>{g.opponent ?? (g.colour === null ? tp("byeParens") : "–")}</td>
                  <td>{g.colour === null ? "–" : g.colour === "white" ? tc("white") : tc("black")}</td>
                  <td className="num center" style={{ whiteSpace: "nowrap" }}>{ownResult(g)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** The result from the player's side; a drawn Armageddon counts 1 for Black and ½ for White. */
function ownResult(g: PlayerCard["games"][number]): string {
  if (g.result === "NOT_PLAYED") return "–";
  if (g.result === "DRAW" && g.bracket?.koTiebreakStage === "ARMAGEDDON") return g.colour === "white" ? "½ - 1" : "1 - ½";
  return getResultLabel(g.result);
}
