import { ReportHeader } from "./report-header";
import { formatScore } from "@/lib/reports/format";
import type {
  FideRatingReport,
  FideRatingReportGameRow,
  FideRatingReportPlayerRow,
} from "@/lib/export/fide-rating-report";
import { useTranslations } from "next-intl";

/**
 * Printable FIDE rating report (RTG — docs/plans/fide-endorsement.md,
 * Workstream C): one block per player — the opponent list with Rc, per-game
 * W/We (Table 8.1a, 400-point rule), uncounted games marked, the K used and
 * the ΔR total (raw + rounded). All numbers come pre-computed from
 * `buildFideRatingReport` (which delegates to `computeEloChange`), so this
 * component only renders — it can never disagree with the in-app ΔR or the
 * Excel export.
 *
 * Fixed FIDE layout — not column-customizable (like IT1/IT3), because the
 * column set is the B.02 calculation itself.
 */

interface FideRatingReportViewProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  report: FideRatingReport;
}

/** ΔR with an explicit sign, as FIDE prints it (+6.2 / −12). */
function signed(value: number, decimals: number): string {
  const s = value.toFixed(decimals);
  return value >= 0 ? `+${s}` : s;
}

function GameRow({
  game,
  t,
}: {
  game: FideRatingReportGameRow;
  t: ReturnType<typeof useTranslations<"reports">>;
}) {
  return (
    <tr className={`border-b ${game.counted ? "" : "text-muted-foreground"}`}>
      <td className="px-3 py-1.5 tabular-nums">{game.roundNumber}</td>
      <td className="px-3 py-1.5">{game.opponentName}</td>
      <td className="px-3 py-1.5 tabular-nums">{game.opponentFideId ?? "—"}</td>
      <td className="px-3 py-1.5 text-right tabular-nums">
        {game.rc > 0 ? game.rc : t("ratingReportUnrated")}
      </td>
      <td className="px-3 py-1.5 text-center">
        {game.color === "white"
          ? t("ratingReportColorWhite")
          : t("ratingReportColorBlack")}
      </td>
      <td className="px-3 py-1.5 text-right tabular-nums">
        {formatScore(game.w)}
      </td>
      <td className="px-3 py-1.5 text-right tabular-nums">
        {game.we !== null ? game.we.toFixed(2) : "—"}
      </td>
      <td className="px-3 py-1.5 text-center" aria-label={game.counted ? t("ratingReportColRated") : t("ratingReportNotRatedMark")}>
        {game.counted ? "✓" : "†"}
      </td>
    </tr>
  );
}

function PlayerBlock({
  player,
  t,
}: {
  player: FideRatingReportPlayerRow;
  t: ReturnType<typeof useTranslations<"reports">>;
}) {
  return (
    <section className="mb-8" style={{ breakInside: "avoid" }}>
      <h3 className="text-base font-bold">
        {player.name}
        {player.fideId && (
          <span className="text-muted-foreground font-normal ml-2 tabular-nums">
            {player.fideId}
          </span>
        )}
        {player.federation && (
          <span className="text-muted-foreground font-normal ml-2">
            {player.federation}
          </span>
        )}
      </h3>
      <div className="text-sm text-muted-foreground mb-2 space-x-4">
        <span>
          Ro:{" "}
          <span className="tabular-nums">
            {player.ratingOld > 0
              ? player.ratingOld
              : t("ratingReportUnrated")}
          </span>
        </span>
        <span>
          K: <span className="tabular-nums">{player.k}</span>
        </span>
      </div>

      {player.games.length > 0 && (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-3 py-2 text-left font-medium w-12">
                  {t("ratingReportColRound")}
                </th>
                <th className="px-3 py-2 text-left font-medium">
                  {t("ratingReportColOpponent")}
                </th>
                <th className="px-3 py-2 text-left font-medium w-24">
                  {t("ratingReportColFideId")}
                </th>
                <th className="px-3 py-2 text-right font-medium w-16">Rc</th>
                <th className="px-3 py-2 text-center font-medium w-14">
                  {t("ratingReportColColor")}
                </th>
                <th className="px-3 py-2 text-right font-medium w-12">W</th>
                <th className="px-3 py-2 text-right font-medium w-14">We</th>
                <th className="px-3 py-2 text-center font-medium w-16">
                  {t("ratingReportColRated")}
                </th>
              </tr>
            </thead>
            <tbody>
              {player.games.map((game, i) => (
                <GameRow key={i} game={game} t={t} />
              ))}
              {!player.insufficient && (
                <tr className="font-semibold">
                  <td className="px-3 py-1.5" colSpan={3}>
                    {t("ratingReportTotal")}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {t("ratingReportGamesCounted", {
                      count: player.gamesCounted,
                    })}
                  </td>
                  <td />
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {formatScore(player.w)}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {player.we.toFixed(2)}
                  </td>
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {player.insufficient ? (
        <p className="text-sm text-muted-foreground italic mt-2">
          {t("ratingReportNoRatedGames")}
        </p>
      ) : (
        <div className="text-sm mt-2 space-x-6">
          <span>
            <span className="font-medium">
              {t("ratingReportDeltaRaw")}:{" "}
            </span>
            <span className="tabular-nums">{signed(player.deltaRaw, 2)}</span>
          </span>
          <span>
            <span className="font-medium">
              {t("ratingReportDeltaRounded")}:{" "}
            </span>
            <span className="tabular-nums">{signed(player.delta, 0)}</span>
          </span>
          <span>
            <span className="font-medium">{t("ratingReportNewRating")}: </span>
            <span className="tabular-nums">{player.ratingNew}</span>
          </span>
        </div>
      )}
    </section>
  );
}

export function FideRatingReportView({
  tournament,
  report,
}: FideRatingReportViewProps) {
  const t = useTranslations("reports");

  const meta = [
    report.tournament.federation
      ? `${t("ratingReportFederation")}: ${report.tournament.federation}`
      : null,
    report.tournament.timeControlType
      ? `${t("ratingReportRatingList")}: ${report.tournament.timeControlType}`
      : null,
    report.tournament.timeControl
      ? `${t("ratingReportTimeControl")}: ${report.tournament.timeControl}`
      : null,
  ].filter(Boolean);

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={t("ratingReport")}
      />

      {meta.length > 0 && (
        <p className="text-sm text-muted-foreground italic mb-4">
          {meta.join(" · ")}
        </p>
      )}

      {report.players.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("ratingReportNoPlayers")}
        </p>
      ) : (
        report.players.map((player) => (
          <PlayerBlock key={player.playerId} player={player} t={t} />
        ))
      )}

      <div className="text-xs text-muted-foreground mt-6 space-y-1">
        <p>{"†"} {t("ratingReportFootnoteUncounted")}</p>
        <p>{t("ratingReportFootnoteByes")}</p>
        <p>{t("ratingReportFootnoteRounding")}</p>
      </div>
    </div>
  );
}
