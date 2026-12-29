"use client";

import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { isSystem } from "@/lib/tournament-types";
import { saveRrHostPlayer } from "./round-api";

/**
 * PairingsView before the first round: the simultaneous-RR host picker and
 * the generate button. The host selection is state of PairingsView so it
 * survives a delete-all.
 */
export function PairingsEmptyState({
  tournamentId,
  tournamentType,
  rrMode,
  rrAuto,
  readOnly,
  players,
  selectedHostId,
  setSelectedHostId,
  generating,
  handleGenerateRound,
  handlePreviewRound,
}: {
  tournamentId: string;
  tournamentType: string;
  rrMode: string;
  rrAuto: boolean;
  readOnly: boolean;
  players: { id: string; name: string; startingRank: number }[];
  selectedHostId: string;
  setSelectedHostId: (id: string) => void;
  generating: boolean;
  handleGenerateRound: () => Promise<void>;
  /** "Preview next round" (Phase 5); absent → no button. */
  handlePreviewRound?: () => void;
}) {
  const t = useTranslations("pairing");
  const tc = useTranslations("common");
  const th = useTranslations("arbiterHelp");

  return (
        <div className="bg-empty">
          <h3>{t("noRoundsYet")}</h3>
          {!readOnly && rrMode === "simultaneous" && (
            <div
              style={{
                marginTop: 14,
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <label className="bg-label" style={{ marginBottom: 0 }}>
                {t("hostPlayer")}
              </label>
              <Select value={selectedHostId} onValueChange={(v) => setSelectedHostId(v ?? "")} items={Object.fromEntries(players.map((p) => [p.id, p.name]))}>
                <SelectTrigger aria-label={t("hostPlayer")} className="w-64">
                  <SelectValue placeholder={t("selectHost")} />
                </SelectTrigger>
                <SelectContent>
                  {players.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {!readOnly && (
          <div style={{ marginTop: 14 }}>
            <button
              type="button"
              className="bg-btn acc"
              title={th(rrAuto ? "pairings.generateAll" : "pairings.generate")}
              onClick={async () => {
                if (rrMode === "simultaneous" && selectedHostId) {
                  await saveRrHostPlayer(tournamentId, selectedHostId);
                }
                handleGenerateRound();
              }}
              disabled={generating || (rrMode === "simultaneous" && !selectedHostId)}
            >
              {generating
                ? tc("generating")
                : isSystem(tournamentType, "ROUND_ROBIN")
                  ? rrMode === "manual"
                    ? t("addRound")
                    : t("generateAllRounds")
                  : t("generateRound1")}
            </button>
            {/* Pairing preview (docs/plans/arbiter-flexibility.md, Phase 5):
                round 1, or the whole schedule, as it would be — nothing written
                (the host of a simultaneous exhibition is saved first). */}
            {handlePreviewRound && (
              <button
                type="button"
                className="bg-btn ghost"
                style={{ marginLeft: 8 }}
                onClick={async () => {
                  if (rrMode === "simultaneous" && selectedHostId) {
                    await saveRrHostPlayer(tournamentId, selectedHostId);
                  }
                  handlePreviewRound();
                }}
                disabled={generating || (rrMode === "simultaneous" && !selectedHostId)}
                data-testid="preview-next-round"
              >
                {t("preview.open")}
              </button>
            )}
          </div>
          )}
        </div>
  );
}
