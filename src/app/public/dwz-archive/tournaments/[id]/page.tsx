import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getArchiveTournament } from "@/lib/legacy-archive/queries";
import { formatDwzWithIndex } from "@/lib/dwz/format";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("pageTitle");
  const detail = await getArchiveTournament(id);
  return {
    title: buildPageTitle({
      page: t("dwzArchiveTournament"),
      contexts: detail ? [detail.tournament.name] : [],
    }),
  };
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

function deltaColor(n: number): string {
  return n > 0 ? "var(--bg-ok)" : n < 0 ? "var(--bg-err)" : "var(--bg-muted)";
}

/**
 * One historical DWZ tournament: header metadata, the evaluation table
 * (old → new DWZ per player) and — behind an explicit `?games=1` link, because
 * a large open carries ~1000 rows — the archived game list.
 */
export default async function DwzArchiveTournamentPage({
  params,
  searchParams,
}: PageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const gamesParam = Array.isArray(sp.games) ? sp.games[0] : sp.games;
  const showGames = gamesParam === "1" || gamesParam === "true";

  const detail = await getArchiveTournament(id, { includeGames: showGames });
  if (!detail) notFound();

  const t = await getTranslations("dwzArchive");
  const format = await getFormat();
  const { tournament, evaluations, games, gameCount } = detail;

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <p style={{ marginBottom: 12 }}>
        <Link href="/public/dwz-archive">{t("backToIndex")}</Link>
      </p>

      <h1 className="bg-h1">{tournament.name}</h1>
      <dl
        style={{
          display: "grid",
          gridTemplateColumns: "auto 1fr",
          gap: "4px 16px",
          margin: "0 0 24px",
          color: "var(--bg-muted, #666)",
        }}
      >
        <dt>{t("labelTcode")}</dt>
        <dd style={{ margin: 0 }}>{tournament.tcode ?? "—"}</dd>
        <dt>{t("labelVkz")}</dt>
        <dd style={{ margin: 0 }}>{tournament.organisationVkz ?? "—"}</dd>
        <dt>{t("labelRounds")}</dt>
        <dd style={{ margin: 0 }}>{tournament.rounds ?? "—"}</dd>
        <dt>{t("labelFinishedOn")}</dt>
        <dd style={{ margin: 0 }}>{(format.day(tournament.finishedOn) || "—")}</dd>
        <dt>{t("labelComputedOn")}</dt>
        <dd style={{ margin: 0 }}>{(format.day(tournament.computedOn) || "—")}</dd>
      </dl>

      <h2 className="bg-h2">{t("evaluationsTitle")}</h2>
      {evaluations.length === 0 ? (
        <p style={{ color: "var(--bg-muted, #666)" }}>{t("noEvaluations")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="bg-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>{t("colPlayer")}</th>
                <th className="right">{t("colDwzOld")}</th>
                <th className="right">{t("colDwzNew")}</th>
                <th className="right">{t("colDelta")}</th>
                <th className="right">{t("colGames")}</th>
                <th className="right">{t("colPoints")}</th>
              </tr>
            </thead>
            <tbody>
              {evaluations.map((e) => (
                <tr key={e.legacyId}>
                  <td>
                    <Link
                      href={`/public/dwz-archive/players/${encodeURIComponent(e.pkz)}`}
                    >
                      {e.playerName ?? e.pkz}
                    </Link>
                  </td>
                  <td className="num right">
                    {formatDwzWithIndex(e.dwzOld, e.dwzOldIndex)}
                  </td>
                  <td className="num right">
                    {formatDwzWithIndex(e.dwzNew, e.dwzNewIndex)}
                  </td>
                  <td className="num right" style={{ color: deltaColor(e.delta) }}>
                    {signed(e.delta)}
                  </td>
                  <td className="num right">{e.games}</td>
                  <td className="num right">{e.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="bg-h2" style={{ marginTop: 32 }}>
        {t("gamesTitle")}
      </h2>
      {gameCount === 0 ? (
        <p style={{ color: "var(--bg-muted, #666)" }}>{t("noGames")}</p>
      ) : !showGames ? (
        <p>
          <Link
            href={`/public/dwz-archive/tournaments/${tournament.legacyId}?games=1`}
            rel="nofollow"
          >
            {t("showGames", { count: gameCount })}
          </Link>
        </p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="bg-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th className="right">{t("colRound")}</th>
                <th className="right">{t("colBoard")}</th>
                <th>{t("colWhite")}</th>
                <th>{t("colBlack")}</th>
                <th>{t("colResult")}</th>
                <th>{t("colDate")}</th>
              </tr>
            </thead>
            <tbody>
              {(games ?? []).map((g) => (
                <tr key={g.legacyId}>
                  <td className="num right">{g.round ?? "—"}</td>
                  <td className="num right">{g.board ?? "—"}</td>
                  <td>{g.whiteName ?? g.whitePkz ?? "—"}</td>
                  <td>{g.blackName ?? g.blackPkz ?? "—"}</td>
                  <td className="num">{g.result}</td>
                  <td>{(format.day(g.playedOn) || "—")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
