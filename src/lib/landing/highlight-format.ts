import type { HighlightType } from "@/generated/prisma/client";

/**
 * Per-highlight-type display metadata (emoji icon + i18n label key) and a
 * defensive formatter for the human description shown in the landing reel.
 *
 * Pure — no React, no DB. The `payload` is JSON written by the detector
 * (src/lib/highlights/detect.ts) and may have missing or wrongly-typed fields
 * (old rows, schema drift), so every read is guarded and falls back to a
 * generic description rather than crashing or interpolating `undefined`.
 */

export const HIGHLIGHT_META: Record<HighlightType, { icon: string; labelKey: string }> = {
  GIANT_SLAYER: { icon: "🗡️", labelKey: "highlightLabelGiantSlayer" },
  UPSET_GIANT_SLAYER: { icon: "🐉", labelKey: "highlightLabelUpsetGiantSlayer" },
  STREAK_3: { icon: "🔥", labelKey: "highlightLabelStreak3" },
  STREAK_5: { icon: "🔥🔥", labelKey: "highlightLabelStreak5" },
  COMEBACK: { icon: "↩️", labelKey: "highlightLabelComeback" },
  CLUB_DERBY: { icon: "🤝", labelKey: "highlightLabelClubDerby" },
  PERFECT_HALF: { icon: "💯", labelKey: "highlightLabelPerfectHalf" },
  BOARD_HERO: { icon: "🦸", labelKey: "highlightLabelBoardHero" },
};

type Translator = (key: string, vars?: Record<string, unknown>) => string;

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function formatHighlightDescription(
  type: HighlightType,
  payload: Record<string, unknown>,
  t: Translator,
): string {
  switch (type) {
    case "GIANT_SLAYER":
    case "UPSET_GIANT_SLAYER": {
      const playerRating = asNumber(payload.playerRating);
      const opponentRating = asNumber(payload.opponentRating);
      if (playerRating === null || opponentRating === null) {
        return t("highlightDescGeneric");
      }
      const key =
        type === "UPSET_GIANT_SLAYER"
          ? "highlightDescUpsetGiantSlayer"
          : "highlightDescGiantSlayer";
      return t(key, { playerRating, opponentRating });
    }
    case "STREAK_3":
    case "STREAK_5": {
      const length = asNumber(payload.length);
      if (length === null) return t("highlightDescGeneric");
      const key = type === "STREAK_5" ? "highlightDescStreak5" : "highlightDescStreak3";
      return t(key, { length });
    }
    case "PERFECT_HALF": {
      const round = asNumber(payload.round);
      if (round === null) return t("highlightDescGeneric");
      return t("highlightDescPerfectHalf", { round });
    }
    case "COMEBACK":
      return t("highlightDescComeback");
    case "CLUB_DERBY":
      return t("highlightDescClubDerby");
    case "BOARD_HERO":
      return t("highlightDescBoardHero");
    default:
      return t("highlightDescGeneric");
  }
}
