import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { GameViewer } from "@/components/public/game-viewer";
import { getFormat } from "@/i18n/get-format";
import { filterGames, gameQuery, readGameFilters } from "@/lib/profile/game-filter";
import { loadProfileGames } from "@/lib/profile/games";
import { pageOf, ProfilePages } from "./profile-pages";

type Query = Record<string, string | undefined>;
type Option = { value: string; label: string };

/** The profile's games with their moves: filter, replay, PGN of one or of all shown. */
export async function ProfileGames({ path, apiPath, profileKey, query }: { path: string; apiPath: string; profileKey: string; query: Query }) {
  const t = await getTranslations("playerProfile");
  const tf = await getTranslations("timeControlType");
  const tc = await getTranslations("common");
  const ts = await getTranslations("scoreSheet");
  const format = await getFormat();
  const all = await loadProfileGames(profileKey);
  const filters = readGameFilters((name) => query[name]);
  const games = filterGames(all, filters);
  const { page, rows } = pageOf(games, query.page);
  const href = (more: Record<string, string>) => `${path}?${gameQuery(filters, { tab: "games", ...more })}`;
  const pgn = (params: string) => `${apiPath}/games.pgn${params && `?${params}`}`;
  const open = query.game ? all.find((g) => g.id === query.game) : undefined;

  const unique = (options: Option[]) => [...new Map(options.map((o) => [o.value, o])).values()];
  const byLabel = (options: Option[]) => unique(options).sort((a, b) => a.label.localeCompare(b.label));
  const fields: { name: keyof typeof filters; label: string; options: Option[] }[] = [
    { name: "tournament", label: t("tournamentColumn"), options: unique(all.map((g) => ({ value: g.tournament.id, label: g.tournament.name }))) },
    { name: "opponent", label: t("opponentFilter"), options: byLabel(all.map((g) => ({ value: g.opponent, label: g.opponent }))) },
    { name: "colour", label: t("colourFilter"), options: [{ value: "white", label: tc("white") }, { value: "black", label: tc("black") }] },
    { name: "format", label: t("formatFilter"), options: byLabel(all.map((g) => ({ value: g.format, label: tf(g.format) }))) },
  ];

  return (
    <section className="space-y-4" style={{ padding: "0 32px 32px" }} aria-labelledby="profile-games">
      <div>
        <h2 id="profile-games" className="bg-h2">
          {t("games")} <span className="count">{all.length}</span>
        </h2>
        <p className="text-sm text-muted-foreground">{t("gamesHint")}</p>
      </div>
      {open && (
        <div className="bg-form-card space-y-3" data-testid="profile-game">
          <Link href={href({ page: String(page) })} className="text-sm underline underline-offset-2">
            ‹ {t("backToList")}
          </Link>
          <h3 className="text-lg font-semibold">
            {open.white} – {open.black} · {open.result}
          </h3>
          <GameViewer pgn={open.pgn} whiteName={open.white} blackName={open.black} resultTag={open.result} status="FINISHED" whiteClockSec={null} blackClockSec={null} />
          <a className="text-sm underline underline-offset-2" href={pgn(`game=${encodeURIComponent(open.id)}`)}>
            {ts("downloadPgn")}
          </a>
        </div>
      )}
      {all.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="profile-games-empty">
          {t("noGames")}
        </p>
      ) : (
        <>
          <form method="get" action={path} className="flex flex-wrap items-end gap-3 print:hidden" data-testid="profile-game-filters">
            <input type="hidden" name="tab" value="games" />
            {fields.map((f) => (
              <label key={f.name} className="bg-field" style={{ maxWidth: 260 }}>
                <span className="bg-label">{f.label}</span>
                <select name={f.name} className="bg-input" defaultValue={filters[f.name] ?? ""} key={filters[f.name] ?? ""}>
                  <option value="">{t("all")}</option>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <button type="submit" className="bg-btn sm">
              {t("filter")}
            </button>
            {Object.keys(filters).length > 0 && (
              <Link href={`${path}?tab=games`} className="bg-btn sm ghost">
                {t("resetFilter")}
              </Link>
            )}
          </form>
          {games.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noMatchingGames")}</p>
          ) : (
            <>
              <p>
                <a className="text-sm underline underline-offset-2" href={pgn(gameQuery(filters))} data-testid="profile-games-pgn">
                  {t("allPgn", { count: games.length })}
                </a>
              </p>
              <div className="overflow-x-auto" style={{ border: "1px solid var(--bg-rule)" }}>
                <table className="bg-table" data-testid="profile-games">
                  <thead>
                    <tr>
                      <th>{tc("white")}</th>
                      <th>{tc("black")}</th>
                      <th>{t("resultColumn")}</th>
                      <th>{t("tournamentColumn")}</th>
                      <th>{t("dateColumn")}</th>
                      <th>{t("formatFilter")}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((g) => (
                      <tr key={g.id}>
                        <td style={{ fontWeight: g.colour === "white" ? 600 : 400 }}>{g.white}</td>
                        <td style={{ fontWeight: g.colour === "black" ? 600 : 400 }}>{g.black}</td>
                        <td className="num whitespace-nowrap">{g.result}</td>
                        <td>
                          {g.tournament.name}, {tc("round")} {g.round}
                        </td>
                        <td className="num text-xs text-muted-foreground">{g.tournament.date ? format.day(g.tournament.date) : "—"}</td>
                        <td>{tf(g.format)}</td>
                        <td className="whitespace-nowrap">
                          <Link href={href({ page: String(page), game: g.id })} className="underline underline-offset-2">
                            {t("replay")}
                          </Link>{" "}
                          <a href={pgn(`game=${encodeURIComponent(g.id)}`)} className="underline underline-offset-2" aria-label={`PGN: ${g.white} – ${g.black}`}>
                            PGN
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ProfilePages page={page} total={games.length} hrefOf={(n) => href({ page: String(n) })} />
            </>
          )}
        </>
      )}
    </section>
  );
}
