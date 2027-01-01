"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { putRoundGames } from "@/components/pairing/round-api";
import { MAX_MATCH_GAMES, type MatchSection } from "@/lib/match-format/sections";
import { SectionsEditor } from "./sections-editor";

/**
 * The sections of one round's matches (`round`: a round key of the knockout,
 * or `encounter` for a Swiss with several games per round), changed on the
 * pairings page. With a result in the round the server asks first.
 */
export function SectionsDialog({
  tournamentId,
  round,
  title,
  sections,
  start,
  maxGames = MAX_MATCH_GAMES,
  clearable = true,
}: {
  tournamentId: string;
  round: string;
  title: string;
  /** The sections now; null = one format. */
  sections: MatchSection[] | null;
  /** The sections to begin with where there are none. */
  start: MatchSection[];
  maxGames?: number;
  /** "One format" again: not for a 1-against-1 match, whose games are its sections. */
  clearable?: boolean;
}) {
  const t = useTranslations("matchFormat");
  const tk = useTranslations("knockout");
  const tc = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [draft, setDraft] = useState<MatchSection[]>(sections ?? start);

  async function save(next: MatchSection[] | null) {
    setWorking(true);
    try {
      let res = await putRoundGames(tournamentId, { round, sections: next });
      if (!res.ok && res.body.code === "KO_GAMES_CONFIRM") {
        if (!window.confirm(res.body.error ?? "")) return;
        res = await putRoundGames(tournamentId, { round, sections: next, confirm: true });
      }
      if (!res.ok) {
        toast.error(res.body.error || tk("saveFailed"));
        return;
      }
      toast.success(tc("saved"));
      setOpen(false);
      router.refresh();
    } catch {
      toast.error(tk("saveFailed"));
    } finally {
      setWorking(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(sections ?? start);
        setOpen(next);
      }}
    >
      <DialogTrigger className="bg-btn ghost sm" data-testid={`sections-${round}`}>
        {t("edit")}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t("hint")}</DialogDescription>
        </DialogHeader>
        <SectionsEditor sections={draft} onChange={setDraft} disabled={working} maxGames={maxGames} />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }}>
          {clearable && sections && (
            <button type="button" className="bg-btn ghost" disabled={working} onClick={() => void save(null)}>
              {t("oneFormat")}
            </button>
          )}
          <button type="button" className="bg-btn acc" disabled={working} onClick={() => void save(draft)}>
            {tc("save")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
