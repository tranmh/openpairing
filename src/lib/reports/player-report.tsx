/**
 * Personal tournament report — server-rendered PDF.
 *
 * Phase 3 of the player journey bundle. Uses @react-pdf/renderer.
 * Until that package is installed, this module exposes a stub that
 * returns an HTML fallback so the route still works during review.
 *
 * To finalize: `npm install @react-pdf/renderer @react-pdf/types` and
 * replace the HTML implementation with the React PDF document below.
 */

import { localeFormat } from "@/lib/locale-format";
import { db } from "@/lib/db";
import { loadPlayerDwzHistory } from "@/lib/dwz/loader";
import { performanceRating } from "@/lib/dwz/formulas";
import { getEmailTranslations } from "@/lib/email/locale";
import { escapeHtml } from "@/lib/email-templates";
import type { BadgeType } from "@/generated/prisma/client";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import { shownBadges } from "@/lib/badges/display";
import { isBadgeEligibleKey } from "@/lib/badges/eligibility";

export interface ReportData {
  player: {
    id: string;
    name: string;
    club: string | null;
    ratingOld: number;
    ratingNew: number | null;
    delta: number | null;
    perfRating: number | null;
  };
  tournament: {
    id: string;
    name: string;
    rounds: number;
    place: number | null;
  };
  rounds: Array<{
    roundNumber: number;
    opponent: string;
    opponentRating: number;
    color: "white" | "black" | null;
    result: string;
    dwzAfter: number | null;
  }>;
  totalScore: number;
  feeStatus: string;
  feeAmount: number | null;
  /** The player's own badges of this tournament (shipped types, catalogue order). */
  achievements: BadgeType[];
}

export async function buildReportData(
  tournamentId: string,
  playerId: string
): Promise<ReportData | null> {
  const [tournament, player, history] = await Promise.all([
    db.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, name: true, rounds: true, prizeCurrency: true, entryFeeAmount: true },
    }),
    db.player.findUnique({
      where: { id: playerId },
      select: {
        id: true,
        name: true,
        club: true,
        ratingNational: true,
        entryFeeStatus: true,
        // The profile key (derivePlayerProfileKey) the player's badges hang on.
        fideId: true,
        pkz: true,
        dwzIndex: true,
        nationalId: true,
        email: true,
      },
    }),
    // The public PDF report: held captain results are left out (team leagues, Phase 6 item 7).
    loadPlayerDwzHistory(tournamentId, playerId, { publicView: true }),
  ]);
  if (!tournament || !player) return null;

  const rows = history?.history ?? [];
  const lastSnapshot = [...rows].reverse().find((r) => r.snapshot !== null);
  const ratingNew = lastSnapshot?.snapshot?.ratingNew ?? null;
  const delta = lastSnapshot?.snapshot?.delta ?? null;

  // Performance rating from rated games
  const ratedGames = (history?.rawGames ?? [])
    .map((g) => ({
      opponentRating: g.opponentRating,
      score:
        g.result === "WHITE_WIN"
          ? g.isWhite
            ? 1
            : 0
          : g.result === "BLACK_WIN"
            ? g.isWhite
              ? 0
              : 1
            : g.result === "DRAW"
              ? 0.5
              : null,
    }))
    .filter((g): g is { opponentRating: number; score: number } => g.score !== null && g.opponentRating > 0);
  const perfRating = ratedGames.length > 0 ? performanceRating(ratedGames) : null;

  const rounds = (history?.rawGames ?? []).map((g) => ({
    roundNumber: g.roundNumber,
    opponent: g.opponentName ?? "(BYE)",
    opponentRating: g.opponentRating,
    color: (g.isWhite ? "white" : "black") as "white" | "black",
    result: g.result,
    dwzAfter: rows.find((r) => r.roundNumber === g.roundNumber)?.snapshot?.ratingNew ?? null,
  }));

  const totalScore = (history?.rawGames ?? []).reduce((sum, g) => {
    if (g.result === "WHITE_WIN") return sum + (g.isWhite ? 1 : 0);
    if (g.result === "BLACK_WIN") return sum + (g.isWhite ? 0 : 1);
    if (g.result === "DRAW" || g.result === "DRAW_FORFEIT" || g.result === "HALF_POINT_BYE") {
      return sum + 0.5;
    }
    if (g.result === "BYE") return sum + 1;
    return sum;
  }, 0);

  // This player's badges of this tournament: the profile derived from the
  // player's identity. A player without one — or known only by an email
  // address, which a family may share — has no badges (isBadgeEligibleKey).
  const profileKey = derivePlayerProfileKey(player);
  const badges = isBadgeEligibleKey(profileKey)
    ? await db.achievementBadge.findMany({
        where: {
          profile: { profileKey },
          payload: { path: ["tournamentId"], equals: tournamentId } as never,
        },
        select: { type: true },
      })
    : [];

  return {
    player: {
      id: player.id,
      name: player.name,
      club: player.club,
      ratingOld: player.ratingNational,
      ratingNew,
      delta,
      perfRating,
    },
    tournament: {
      id: tournament.id,
      name: tournament.name,
      rounds: tournament.rounds,
      place: null, // computed by Phase 4 standings/profile resolver
    },
    rounds,
    totalScore,
    feeStatus: player.entryFeeStatus,
    feeAmount: tournament.entryFeeAmount ? Number(tournament.entryFeeAmount) : null,
    achievements: shownBadges(badges).map((b) => b.type),
  };
}

/**
 * HTML fallback. Replace with a @react-pdf/renderer document once the
 * package is installed.
 */
export async function renderReportHtml(data: ReportData, locale: string): Promise<string> {
  const t = await getEmailTranslations(locale, "reports");
  const tBadges = await getEmailTranslations(locale, "badges");
  // Served as text/html on the app origin: every name is text, never markup.
  const e = escapeHtml;
  const rows = data.rounds
    .map(
      (r) =>
        `<tr><td>${r.roundNumber}</td><td>${e(r.opponent)} (${r.opponentRating || "—"})</td><td>${r.color}</td><td>${r.result}</td><td>${r.dwzAfter ?? "—"}</td></tr>`
    )
    .join("");
  const achievements = data.achievements.map((type) => e(tBadges(`${type}.title`))).join(", ");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${e(t("title"))} — ${e(data.tournament.name)}</title>
<style>body{font-family:sans-serif;max-width:720px;margin:24px auto;padding:0 16px;color:#1a1a1a}h1{font-size:24px;margin:0 0 4px}.muted{color:#666}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ddd;padding:6px;text-align:left}.kpi{display:inline-block;margin-right:16px}</style>
</head><body>
<h1>${e(data.player.name)}</h1>
<p class="muted">${e(data.player.club ?? "")}</p>
<h2>${e(data.tournament.name)}</h2>
<p>
  <span class="kpi"><strong>${t("score")}:</strong> ${localeFormat(locale).score(data.totalScore)}</span>
  <span class="kpi"><strong>${t("ratingChange")}:</strong> ${data.player.ratingOld} → ${data.player.ratingNew ?? "—"} (${data.player.delta != null ? (data.player.delta > 0 ? "+" : "") + data.player.delta : "—"})</span>
  <span class="kpi"><strong>${t("performance")}:</strong> ${data.player.perfRating ?? "—"}</span>
  <span class="kpi"><strong>${t("entryFee")}:</strong> ${data.feeStatus}${data.feeAmount ? ` (${localeFormat(locale).tiebreak(data.feeAmount)})` : ""}</span>
</p>
${achievements ? `<p><strong>${t("achievements")}:</strong> ${achievements}</p>` : ""}
<table><thead><tr><th>${t("round")}</th><th>${t("opponent")}</th><th>${t("color")}</th><th>${t("result")}</th><th>${t("dwzAfter")}</th></tr></thead><tbody>${rows}</tbody></table>
</body></html>`;
}
