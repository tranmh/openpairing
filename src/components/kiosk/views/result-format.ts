import type { GameResult } from "@/generated/prisma/client";

/**
 * A game result as the kiosk views show it: "1 — 0" for a game, the points
 * of a bye ("1" full point, "½", "0"), "—" when not played. Shared by the
 * pairings, latest-results and knockout-bracket views, so no view prints a
 * raw GameResult. Byes carry only their points: the views name the missing
 * opponent with the `kiosk.bye` label.
 */
export function formatKioskResult(result: GameResult | string): string {
  switch (result) {
    case "WHITE_WIN":
    case "WHITE_WIN_FORFEIT":
      return "1 — 0";
    case "BLACK_WIN":
    case "BLACK_WIN_FORFEIT":
      return "0 — 1";
    case "DRAW":
    case "DRAW_FORFEIT":
      return "½ — ½";
    case "DOUBLE_FORFEIT":
      return "0 — 0";
    case "BYE":
      return "1";
    case "HALF_POINT_BYE":
      return "½";
    case "ZERO_POINT_BYE":
      return "0";
    case "NOT_PLAYED":
    default:
      return "—";
  }
}
