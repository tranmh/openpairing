import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { countTournamentEntries, type AggregatedTournament } from "@/lib/profile/aggregate";
import { loadOutcome } from "@/lib/profile/places";
import { pageOf, ProfilePages } from "./profile-pages";

/** Every tournament of the profile with its date, place and points. */
export async function ProfileTournaments({ path, tournaments, page: requested }: { path: string; tournaments: readonly AggregatedTournament[]; page: string | undefined }) {
  const t = await getTranslations("playerProfile");
  // "Moved to {name}" — the reason the move writes on the withdrawn row.
  const tApi = await getTranslations("tournamentApi");
  const format = await getFormat();
  const { page, rows } = pageOf(tournaments, requested);
  const outcomes = await Promise.all(rows.map(loadOutcome));
  return (
    <section style={{ padding: "0 32px 32px" }} aria-labelledby="profile-tournaments">
      <h2 id="profile-tournaments" className="bg-h2" style={{ marginBottom: 14 }}>
        {t("tournamentHistory")} <span className="count">{countTournamentEntries(tournaments)}</span>
      </h2>
      {tournaments.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noHistory")}</p>
      ) : (
        <div className="overflow-x-auto" style={{ border: "1px solid var(--bg-rule)" }}>
          <table className="bg-table" data-testid="profile-tournaments">
            <thead>
              <tr>
                <th>{t("tournamentColumn")}</th>
                <th>{t("dateColumn")}</th>
                <th>{t("placeColumn")}</th>
                <th className="right">{t("pointsColumn")}</th>
                <th className="right">{t("gamesColumn")}</th>
                <th className="right">{t("wdlColumn")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((trn, i) => {
                const { place, points } = outcomes[i];
                return (
                  <tr key={trn.tournamentId + trn.playerId}>
                    <td style={{ fontWeight: 500 }}>
                      <Link href={`/public/tournaments/${trn.tournamentId}`} style={{ color: "inherit", textDecoration: "none", borderBottom: "1px dotted var(--bg-rule2)" }}>
                        {trn.tournamentName}
                      </Link>
                      {trn.movedTo && <div className="text-xs font-normal text-muted-foreground">{tApi("playerMovedReason", { name: trn.movedTo.tournamentName })}</div>}
                    </td>
                    <td className="num text-xs text-muted-foreground">{trn.tournamentDate ? format.day(trn.tournamentDate) : "—"}</td>
                    <td className="whitespace-nowrap">
                      {place ? (
                        t(place.team ? "placeTeam" : place.group ? "placeInGroup" : "placeOf", { place: place.place, total: place.total, group: place.group ?? "" })
                      ) : trn.completed ? (
                        "—"
                      ) : (
                        <span className="text-muted-foreground">{t("running")}</span>
                      )}
                    </td>
                    <td className="num right">{points === null ? "—" : format.score(points)}</td>
                    <td className="num right">{trn.totalGames}</td>
                    <td className="num right whitespace-nowrap">
                      {trn.wins} / {trn.draws} / {trn.losses}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ProfilePages page={page} total={tournaments.length} hrefOf={(n) => `${path}?tab=tournaments&page=${n}`} />
    </section>
  );
}
