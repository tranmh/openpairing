"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { buildKoRoundLabel } from "@/lib/knockout";
import { MAX_KO_GAMES, readRoundGames, roundKeys, type KoGamesConfig } from "@/lib/knockout/round-games";
import { putRoundGames } from "./round-api";

/**
 * Games per match, round by round (the final and the match for third place
 * each their own). Every choice saves at once; with results in the round the
 * server asks first, and it never drops a game with a result.
 */
export function KoRoundGames({
  tournamentId,
  rules,
  winnerRounds,
  doubleElimination,
  splitStart = false,
  loserRounds,
  thirdPlaceMatch,
}: {
  tournamentId: string;
  rules: KoGamesConfig;
  winnerRounds: number;
  doubleElimination: boolean;
  splitStart?: boolean;
  /** The rounds of the lower bracket, once the bracket stands. */
  loserRounds?: number;
  thirdPlaceMatch: boolean;
}) {
  const t = useTranslations("knockout");
  const tc = useTranslations("common");
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const stored = readRoundGames(rules.koRoundGames);
  const keys = roundKeys(winnerRounds, { doubleElimination, thirdPlaceMatch, splitStart, loserRounds });
  const double = doubleElimination ? { loserRounds: loserRounds ?? 0 } : undefined;

  async function save(round: string, games: number) {
    setWorking(true);
    try {
      let res = await putRoundGames(tournamentId, { round, games });
      if (!res.ok && res.body.code === "KO_GAMES_CONFIRM") {
        if (!window.confirm(res.body.error ?? "")) return;
        res = await putRoundGames(tournamentId, { round, games, confirm: true });
      }
      if (!res.ok) toast.error(res.body.error || t("saveFailed"));
      else toast.success(tc("saved"));
      router.refresh();
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setWorking(false);
    }
  }

  return (
    <Dialog>
      <DialogTrigger className="bg-btn ghost sm" data-testid="ko-round-games">
        {t("games.title")}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("games.title")}</DialogTitle>
          <DialogDescription>{t("games.hint")}</DialogDescription>
        </DialogHeader>
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "8px 16px", alignItems: "center" }}>
          {keys.map((key) => {
            const label = buildKoRoundLabel(roundOf(key, winnerRounds), winnerRounds, t, double);
            return (
              <label key={key} style={{ display: "contents" }}>
                <span>{label}</span>
                <select
                  className="bg-input"
                  style={{ width: 80 }}
                  value={stored[key] ?? rules.koGamesPerMatch ?? 1}
                  disabled={working}
                  onChange={(e) => void save(key, Number(e.target.value))}
                >
                  {Array.from({ length: MAX_KO_GAMES }, (_, i) => (
                    <option key={i + 1} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The bracket position a key names (round-games.ts, `roundGamesKey` the other way round). */
function roundOf(key: string, winnerRounds: number): { koBracketType: string; koRoundIndex: number; koTiebreakStage: null } {
  const round = (koBracketType: string, koRoundIndex: number) => ({ koBracketType, koRoundIndex, koTiebreakStage: null });
  if (key === "third") return round("THIRD_PLACE", 0);
  if (key === "grandFinal") return round("GRAND_FINAL", 0);
  if (key.startsWith("loser")) return round("LOSER", Number(key.slice(5)) - 1);
  return round("WINNER", winnerRounds - Math.log2(Number(key)));
}
