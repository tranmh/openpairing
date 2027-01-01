"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { IdCard } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { PlayerCard } from "@/lib/player-card";
import { useFormat } from "@/i18n/use-format";
import { ReportMarks } from "@/components/player-reports/reports";
import { PlayerCardBody } from "./player-card-body";
import { loadPlayerCard } from "./round-api";

/** `of`: the tournament of the player row, where a page lists players of several stages. */
const OpenCard = createContext<((playerId: string, of?: string) => void) | null>(null);

/**
 * Around the pages of a tournament (both layouts): a click on a name opens the
 * player's statistics beside the page (over it on a phone). Nothing of the
 * page behind it changes. `publicSlug`: the public pages, with what they may show.
 */
export function PlayerCardScope({ tournamentId, publicSlug, children }: { tournamentId: string; publicSlug?: string; children: ReactNode }) {
  const [shown, setShown] = useState<{ playerId: string; of?: string } | null>(null);
  const open = useCallback((playerId: string, of?: string) => setShown({ playerId, of }), []);
  return (
    <OpenCard.Provider value={open}>
      {children}
      <Sheet open={shown !== null} onOpenChange={(open) => !open && setShown(null)}>
        <SheetContent className="player-card w-full overflow-y-auto p-5 sm:max-w-xl data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
          {shown !== null && <Card key={shown.playerId} tournamentId={shown.of ?? tournamentId} publicSlug={publicSlug && (shown.of ?? publicSlug)} playerId={shown.playerId} />}
        </SheetContent>
      </Sheet>
    </OpenCard.Provider>
  );
}

/** A player's name; inside a `PlayerCardScope` a button that opens the card, elsewhere just the name. */
export function PlayerName({ id, name, of }: { id: string | undefined; name: string; of?: string }) {
  const open = useContext(OpenCard);
  const t = useTranslations("playerCard");
  if (!open || !id) return <>{name}</>;
  return (
    <>
      <button type="button" className="player-name" title={`${t("title")}: ${name}`} onClick={() => open(id, of)}>
        {name}
      </button>
      <ReportMarks playerId={id} />
    </>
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

function Card({ tournamentId, publicSlug, playerId }: { tournamentId: string; publicSlug?: string; playerId: string }) {
  const t = useTranslations("playerCard");
  const tt = useTranslations("team");
  const tc = useTranslations("common");
  const format = useFormat();
  const [card, setCard] = useState<PlayerCard | "failed" | null>(null);
  useEffect(() => {
    let gone = false;
    loadPlayerCard(publicSlug ? { publicSlug } : { tournamentId }, playerId)
      .then((res) => !gone && setCard(res.ok ? res.data.card : "failed"))
      .catch(() => !gone && setCard("failed"));
    return () => {
      gone = true;
    };
  }, [tournamentId, publicSlug, playerId]);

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
      <PlayerCardBody card={card} />
    </>
  );
}
