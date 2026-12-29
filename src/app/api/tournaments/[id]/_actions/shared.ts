/**
 * What both type conversions of PUT /api/tournaments/[id] use: the conversion
 * before round 1 (`convert-type.ts`) and after rounds were played
 * (`convert-after-rounds.ts`).
 */
import type { Prisma, TournamentType } from "@/generated/prisma/client";
import type { ConversionRefusal } from "@/lib/tournament-conversion";
import { applyRecommendedTiebreakConfig } from "@/lib/tournament-settings/convert-after-rounds";
import { logAudit } from "@/lib/audit";

/** i18n keys (namespace `tournamentApi`) for a refused type conversion. */
export const CONVERSION_REFUSAL_I18N_KEY: Record<ConversionRefusal, string> = {
  SAME_TYPE: "cannotConvertSameType",
  CROSS_FAMILY: "cannotConvertAcrossFamilies",
  TOTAL_ROUNDS_TOO_SMALL: "convertTotalRoundsTooSmall",
  CUT_SIZE_REQUIRED: "convertCutSizeRequired",
  CUT_SIZE_INVALID: "convertCutSizeInvalid",
};

/** The target type's recommended tiebreaks replace the configured ones (audited). */
export async function resetTiebreaksAudited(
  tx: Prisma.TransactionClient,
  args: { id: string; userId: string; from: TournamentType; to: TournamentType },
) {
  const { id, userId, from, to } = args;
  const tiebreaks = await applyRecommendedTiebreakConfig(tx, { id, to });
  await logAudit(
    {
      tournamentId: id,
      actorUserId: userId,
      type: "TOURNAMENT_SETTINGS_UPDATED",
      payload: {
        action: "convertTypeTiebreakReset",
        from,
        to,
        tiebreaks,
      },
    },
    tx,
  );
}
