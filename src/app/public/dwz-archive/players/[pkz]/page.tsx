import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getArchivePlayer } from "@/lib/legacy-archive/queries";
import { loadRatingHistory } from "@/lib/profile/rating-history";
import { RatingHistoryCard } from "@/components/profile/rating-history-card";
import { formatDwzWithIndex } from "@/lib/dwz/format";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ pkz: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { pkz } = await params;
  const t = await getTranslations("pageTitle");
  const profile = await getArchivePlayer(decodeURIComponent(pkz).trim());
  return {
    title: buildPageTitle({
      page: t("dwzArchivePlayer"),
      contexts: profile ? [profile.person.displayName] : [],
    }),
    // Historical, unclaimable data — keep it out of the index so it never
    // outranks the player's live profile.
    robots: { index: false, follow: true },
  };
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

/**
 * Archive profile for a person who exists only in the retired portal64 data:
 * master data, club-membership history, the DWZ history chart (fed by
 * `RatingHistorySnapshot`, whose legacy rows carry no `validityPeriod` — the
 * card falls back to the observation date) and the per-tournament evaluations.
 *
 * The live `/public/players/[slugOrId]` page redirects here when a DSB profile
 * key resolves to nothing but an archive person.
 */
export default async function DwzArchivePlayerPage({ params }: PageProps) {
  const { pkz: rawPkz } = await params;
  const pkz = decodeURIComponent(rawPkz).trim();
  const profile = await getArchivePlayer(pkz);
  if (!profile) notFound();

  const t = await getTranslations("dwzArchive");
  const format = await getFormat();
  const { person, evaluations, memberships, gameCount } = profile;
  const history = await loadRatingHistory({ pkz, fideId: null });

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }}>
      <p style={{ marginBottom: 12 }}>
        <Link href="/public/dwz-archive">{t("backToIndex")}</Link>
      </p>

      <h1 className="bg-h1">
        {person.displayName}
        <span
          style={{
            marginLeft: 10,
            padding: "1px 6px",
            fontSize: "0.75rem",
            fontWeight: 400,
            border: "1px solid var(--bg-rule2, #999)",
            color: "var(--bg-muted, #555)",
          }}
        >
          {t("badge")}
        </span>
      </h1>
      <p style={{ color: "var(--bg-muted, #666)", marginBottom: 20 }}>
        {t("playerNotice")}
      </p>

      <dl
        style={{
          display: "grid",
          gridTemplateColumns: "auto 1fr",
          gap: "4px 16px",
          margin: "0 0 24px",
          color: "var(--bg-muted, #666)",
        }}
      >
        <dt>{t("labelPkz")}</dt>
        <dd style={{ margin: 0 }}>{person.pkz}</dd>
        <dt>{t("labelBirthYear")}</dt>
        <dd style={{ margin: 0 }}>{person.birthYear ?? "—"}</dd>
        <dt>{t("labelTitle")}</dt>
        <dd style={{ margin: 0 }}>{person.title ?? "—"}</dd>
        <dt>{t("labelNation")}</dt>
        <dd style={{ margin: 0 }}>{person.nation ?? "—"}</dd>
        <dt>{t("labelFideId")}</dt>
        <dd style={{ margin: 0 }}>{person.fideId ?? "—"}</dd>
        <dt>{t("labelGameCount")}</dt>
        <dd style={{ margin: 0 }}>{gameCount}</dd>
      </dl>

      {history.DWZ.length >= 2 ? (
        <div style={{ marginBottom: 32 }}>
          <RatingHistoryCard ratingType="DWZ" series={history.DWZ} />
        </div>
      ) : null}

      <h2 className="bg-h2">{t("membershipsTitle")}</h2>
      {memberships.length === 0 ? (
        <p style={{ color: "var(--bg-muted, #666)" }}>{t("noMemberships")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="bg-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>{t("colClub")}</th>
                <th>{t("colVkz")}</th>
                <th>{t("colMemberNo")}</th>
                <th>{t("colFrom")}</th>
                <th>{t("colUntil")}</th>
              </tr>
            </thead>
            <tbody>
              {memberships.map((m) => (
                <tr key={m.legacyId}>
                  <td>
                    {m.clubSlug && m.clubName ? (
                      <Link href={`/public/clubs/${m.clubSlug}`}>{m.clubName}</Link>
                    ) : (
                      (m.clubName ?? "—")
                    )}
                  </td>
                  <td>{m.clubVkz}</td>
                  <td>{m.spielernummer ?? "—"}</td>
                  <td>{(format.day(m.von) || "—")}</td>
                  <td>{m.bis ? format.day(m.bis) : t("membershipOpen")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="bg-h2" style={{ marginTop: 32 }}>
        {t("playerEvaluationsTitle")}
      </h2>
      {evaluations.length === 0 ? (
        <p style={{ color: "var(--bg-muted, #666)" }}>{t("noEvaluations")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="bg-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>{t("colDate")}</th>
                <th>{t("colTournament")}</th>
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
                  <td>{(format.day(e.observedAt ?? e.tournament.finishedOn) || "—")}</td>
                  <td>
                    <Link
                      href={`/public/dwz-archive/tournaments/${e.tournament.legacyId}`}
                    >
                      {e.tournament.name}
                    </Link>
                  </td>
                  <td className="num right">
                    {formatDwzWithIndex(e.dwzOld, e.dwzOldIndex)}
                  </td>
                  <td className="num right">
                    {formatDwzWithIndex(e.dwzNew, e.dwzNewIndex)}
                  </td>
                  <td
                    className="num right"
                    style={{
                      color:
                        e.delta > 0
                          ? "var(--bg-ok)"
                          : e.delta < 0
                            ? "var(--bg-err)"
                            : "var(--bg-muted)",
                    }}
                  >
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
    </div>
  );
}
