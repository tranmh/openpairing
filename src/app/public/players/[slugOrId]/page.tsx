import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getTranslations, getFormatter } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { resolvePlayerProfile } from "@/lib/public/resolve-player-profile";
import { db } from "@/lib/db";
import { loadProfileData } from "@/lib/profile/load-profile-data";
import { countTournamentEntries } from "@/lib/profile/aggregate";
import { buildCareerDwzSeries } from "@/lib/profile/career-dwz";
import { loadRatingHistory } from "@/lib/profile/rating-history";
import { parsePlayerProfileKey } from "@/lib/profile/key";
import { legacyPersonExists } from "@/lib/legacy-archive/queries";
import {
  buildProfileStatTiles,
  mergeCurrentRatings,
} from "@/lib/public/profile-stats";
import {
  winRateByBand,
  overallColorBalance,
  topOpponents,
} from "@/lib/profile/lifetime-stats";
import { CareerDwzCard } from "@/components/profile/career-dwz-card";
import { LifetimeStatsCard } from "@/components/profile/lifetime-stats-card";
import { RatingHistoryCard } from "@/components/profile/rating-history-card";
import { PercentileHistoryCard } from "@/components/profile/percentile-history-card";
import { buildPageTitle } from "@/lib/metadata/page-title";
import {
  loadAgeRankChip,
  loadMilestoneChip,
  loadPercentileBadge,
  loadPerfGapChip,
  loadRankChips,
  loadTalentIndexBadge,
} from "@/lib/rankings/profile-chips";
import { formatAgeAdjusted } from "@/lib/rankings/age-adjusted";
import { loadPercentileHistory } from "@/lib/profile/percentile-history";
import { hasPercentileTrend } from "@/lib/rankings/percentile-series";
import { generateQRCodeSVG } from "@/lib/qr";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import {
  pickPrimaryShareRating,
  playerProfileUrl,
  ratingShareLabel,
} from "@/lib/public/share-links";
import {
  badgeTypesForRatings,
  buildBadgeUrl,
  buildProfileUrl,
  canEmbedBadge,
} from "@/lib/public/embed-snippets";
import { buildPlayerJsonLd, serializeJsonLd } from "@/lib/public/player-jsonld";
import { loadRivals } from "@/lib/public/rivals";
import { loadMoverChip } from "@/lib/rankings/mover-chip";
import { RANKING_TYPES, RATING_COLUMN } from "@/lib/rankings/ranking-types";
import { PlayerShareBar } from "@/components/profile/player-share-bar";
import { CompareButton } from "@/components/profile/compare-button";
import { ClaimProfileLink } from "@/components/profile/claim-profile-link";
import { MoverChip } from "@/components/profile/mover-chip";
import { RivalsSection } from "@/components/profile/rivals-section";
import { EmbedSnippet } from "@/components/profile/embed-snippet";
import { BadgesWall } from "@/components/profile/badges-wall";
import { profileBadgesShown } from "@/lib/badges/display";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slugOrId: string }>;
}

export async function generateMetadata({ params }: PageProps) {
  const { slugOrId } = await params;
  const resolved = await resolvePlayerProfile(slugOrId);
  const t = await getTranslations("pageTitle");
  if (!resolved) return { title: t("playerProfile") };
  const name =
    resolved.kind === "canonical"
      ? resolved.profile.displayName ??
        resolved.profile.claimedByUser?.name ??
        resolved.entry?.name ??
        slugOrId
      : resolved.kind === "rating-list"
        ? resolved.entry.name
        : resolved.tournaments[0]?.playerName ?? resolved.entry?.name ?? resolved.profileKey;
  const description =
    resolved.kind === "canonical"
      ? resolved.profile.bio ?? `${name} on OpenPairing`
      : `Cross-tournament profile for ${name} (unclaimed). Sign in to claim.`;
  const robots =
    resolved.kind === "canonical"
      ? { index: true, follow: true }
      : { index: false, follow: true };
  return {
    title: buildPageTitle({ page: t("playerProfile"), contexts: [name] }),
    description,
    robots,
    openGraph: { title: name, description, images: [`/api/og/player/${slugOrId}`] },
  };
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();
}

export default async function PlayerProfilePage({ params }: PageProps) {
  const { slugOrId } = await params;
  const resolved = await resolvePlayerProfile(slugOrId);
  if (!resolved) {
    // Archive fallback: a DSB profile key with no current rating-list entry and
    // no tournament here may still be a person from the retired portal64 data.
    // Their history lives on the read-only archive profile.
    const parsedKey = parsePlayerProfileKey(slugOrId);
    if (parsedKey?.type === "dsb" && (await legacyPersonExists(parsedKey.pkz))) {
      redirect(`/public/dwz-archive/players/${encodeURIComponent(parsedKey.pkz)}`);
    }
    notFound();
  }

  const t = await getTranslations("playerProfile");
  const tr = await getTranslations("ratingLookup");
  // "Moved to {name}" — the reason the move writes on the withdrawn row.
  const tApi = await getTranslations("tournamentApi");
  const isRatingList = resolved.kind === "rating-list";
  // Both the stub and rating-list kinds are unclaimed profiles a visitor can
  // sign in and claim.
  const isUnclaimed = resolved.kind !== "canonical";
  const tournaments = resolved.tournaments;
  const profileKey = resolved.kind === "canonical" ? resolved.profile.profileKey : resolved.profileKey;
  const claimed = resolved.kind === "canonical" && !!resolved.profile.claimedByUser;
  const displayName =
    resolved.kind === "canonical"
      ? resolved.profile.displayName ?? resolved.profile.claimedByUser?.name ?? tournaments[0]?.playerName ?? slugOrId
      : resolved.kind === "rating-list"
        ? resolved.entry.name
        : tournaments[0]?.playerName ?? slugOrId;

  // Achievements
  const badges =
    resolved.kind === "canonical"
      ? await db.achievementBadge.findMany({
          where: { profileId: resolved.profile.id },
          orderBy: { awardedAt: "desc" },
        })
      : [];
  // Claimed profiles with a real identity key only (not an email hash).
  const wallBadges = profileBadgesShown({ profileKey, claimed }, badges);

  // Career data: chronological DWZ series + per-game lifetime stats. A
  // rating-list profile has no games here, so skip the work entirely.
  const profileData = isRatingList
    ? { careerInputs: [], games: [], tournamentCount: 0 }
    : await loadProfileData(profileKey);
  const careerSeries = buildCareerDwzSeries(profileData.careerInputs);
  const bands = winRateByBand(profileData.games);
  const colorBalance = overallColorBalance(profileData.games);
  const opponentLeaderboard = topOpponents(profileData.games, 5);

  // Import-based rating history ("Karriere-DWZ-Verlauf"): built purely from the
  // periodic DWZ/FIDE list imports, so it exists even for a rating-list profile
  // that has never played a tournament here. DWZ is keyed by pkz, FIDE by fideId.
  // The merged rating-list entry supplies BOTH ids when it exists — a dsb-keyed
  // player who also carries a FIDE id gets the FIDE series and chips too.
  const parsedKey = parsePlayerProfileKey(profileKey);
  const historyKeys = {
    pkz: resolved.entry?.pkz ?? (parsedKey?.type === "dsb" ? parsedKey.pkz : null),
    fideId: resolved.entry?.fideId ?? (parsedKey?.type === "fide" ? parsedKey.fideId : null),
  };
  const ratingHistory = await loadRatingHistory(historyKeys);
  // "#12 in SC Musterstadt · #418 in Bayern" — from the materialized ranking
  // directory; empty for inactive players or persons not on any list.
  const rankChips = await loadRankChips(historyKeys);
  // "Top 3 % der U16" (current age bracket) + the Jahrgang-percentile
  // development chart — the talent-detection view of the same imports.
  const percentileBadge = await loadPercentileBadge(historyKeys);
  // "Age-adjusted +120" — rating vs. the same-birth-year cohort median (all ages).
  const talentIndexBadge = await loadTalentIndexBadge(historyKeys);
  // "#12 for 2010" — rank within the exact birth-year cohort.
  const ageRankChip = await loadAgeRankChip(historyKeys);
  // "+140 ggü. DWZ über 32 Partien" — the underrated-player detector's
  // performance-vs-DWZ gap; null below MIN_PERF_GAMES or without a DWZ.
  const perfGapChip = await loadPerfGapChip(historyKeys);
  // "1600 erreicht mit 11,4 — schneller als 97 %" — the milestone-record view
  // (youngest-to-X); a career-long signal that never regresses.
  const milestoneChip = await loadMilestoneChip(historyKeys);
  // "🔥 +87 / 30 Tage" — gains-only view of the biggest-movers board.
  const moverChip = await loadMoverChip(historyKeys);
  const percentileHistory = await loadPercentileHistory(historyKeys);

  // ── Share bar / embed / JSON-LD inputs ──────────────────────────────────
  // ONE origin for everything this page emits. Deliberately not derived from
  // x-forwarded-proto / host: those are spoofable, and the embed snippets and
  // JSON-LD below already use getServerBaseUrl() — two different origins on a
  // non-canonical host meant the shared link and the QR code pointed somewhere
  // the structured data did not.
  const baseUrl = getServerBaseUrl();
  const canonicalSlug =
    resolved.kind === "canonical" && resolved.profile.publicSlug
      ? resolved.profile.publicSlug
      : slugOrId;
  const shareUrl = playerProfileUrl(baseUrl, canonicalSlug);
  const qrSvg = await generateQRCodeSVG(shareUrl);
  // Current ratings for every kind: the published rating-list entry wins per
  // type, the last imported history point fills the gaps.
  const { ratings: currentRatings, dwzIndex } = mergeCurrentRatings(resolved.entry, {
    ratings: {
      DWZ: ratingHistory.DWZ.at(-1)?.rating,
      FIDE_STANDARD: ratingHistory.FIDE_STANDARD.at(-1)?.rating,
      FIDE_RAPID: ratingHistory.FIDE_RAPID.at(-1)?.rating,
      FIDE_BLITZ: ratingHistory.FIDE_BLITZ.at(-1)?.rating,
    },
    dwzIndex: ratingHistory.DWZ.at(-1)?.dwzIndex ?? null,
  });
  const primaryShare = pickPrimaryShareRating(
    currentRatings,
    parsedKey?.type === "fide" ? "FIDE" : "DWZ",
  );
  const tShare = await getTranslations("playerProfile.share");
  const shareText = primaryShare
    ? tShare("textWithRating", {
        name: displayName,
        rating: ratingShareLabel(primaryShare),
      })
    : tShare("text", { name: displayName });

  // ── Rivals ──────────────────────────────────────────────────────────────
  // One RankingEntry lookup supplies club / birthYear / rating for every
  // profile kind — same fide-first personKey ladder as profile-chips'
  // findRankingPerson (personKey is unique, so at most one row matches).
  const personKeys = [
    ...(historyKeys.fideId ? [`fide:${historyKeys.fideId.trim()}`] : []),
    ...(historyKeys.pkz ? [`pkz:${historyKeys.pkz.trim()}`] : []),
  ];
  const rankingPerson =
    personKeys.length > 0
      ? await db.rankingEntry.findFirst({
          where: { personKey: { in: personKeys } },
        })
      : null;
  // Primary rating type the same way profile-chips' primaryType() picks it:
  // DWZ first, then FIDE Standard / Rapid / Blitz.
  const rivalType = rankingPerson
    ? (RANKING_TYPES.find((type) => rankingPerson[RATING_COLUMN[type]] !== null) ?? null)
    : null;
  const rivals =
    rankingPerson && rivalType
      ? await loadRivals({
          type: rivalType,
          subjectKey: profileKey,
          // clubSlug, never the free-text club name — only clubSlug is indexed.
          clubSlug: rankingPerson.clubSlug,
          birthYear: rankingPerson.birthYear,
          rating: rankingPerson[RATING_COLUMN[rivalType]],
        })
      : { clubMates: [], cohortRivals: [] };

  // ── Embed badge ─────────────────────────────────────────────────────────
  const badgeSlug =
    resolved.kind === "canonical"
      ? (resolved.profile.publicSlug ?? resolved.profile.profileKey)
      : profileKey;
  // Restrict the picker to the types this player actually has — for EVERY kind,
  // not just rating-list: `currentRatings` is already resolved above (from the
  // entry for a rating-list profile, from the import history otherwise), so a
  // canonical / stub profile no longer offers three options that render "–".
  const availableTypes = badgeTypesForRatings(currentRatings);
  // An email-keyed stub has no rating-list identity at all, so its badge route
  // 404s — an embed panel offering a broken snippet is worse than no panel.
  const showEmbed = canEmbedBadge(profileKey);

  // ── JSON-LD ─────────────────────────────────────────────────────────────
  // Only canonical profiles are indexable (see generateMetadata's robots rule),
  // so only they get structured data.
  const jsonLd =
    resolved.kind === "canonical"
      ? buildPlayerJsonLd({
          name: displayName,
          // The merged entry picks the active membership's club; the ranking
          // directory row is the fallback.
          title: resolved.entry?.title ?? rankingPerson?.title,
          club: resolved.entry?.club ?? rankingPerson?.club,
          url: `${baseUrl}/public/players/${canonicalSlug}`,
          ratings: (
            [
              ["DWZ", currentRatings.DWZ],
              ["FIDE Standard", currentRatings.FIDE_STANDARD],
              ["FIDE Rapid", currentRatings.FIDE_RAPID],
              ["FIDE Blitz", currentRatings.FIDE_BLITZ],
            ] as const
          ).flatMap(([label, value]) =>
            typeof value === "number" && Number.isFinite(value)
              ? [{ label, value }]
              : [],
          ),
        })
      : null;
  const tRankings = await getTranslations("rankings");
  const tPercentile = await getTranslations("playerProfile.percentileBadge");
  const tTalentIndex = await getTranslations("playerProfile.talentIndexBadge");
  const tPerfGap = await getTranslations("playerProfile.perfGapChip");
  const tMilestone = await getTranslations("playerProfile.milestoneChip");
  const format = await getFormatter();
  const local = await getFormat();
  const fmtMilestoneAge = (a: number) =>
    format.number(a, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const historyCards = (
    [
      ["DWZ", ratingHistory.DWZ],
      ["FIDE_STANDARD", ratingHistory.FIDE_STANDARD],
      ["FIDE_RAPID", ratingHistory.FIDE_RAPID],
      ["FIDE_BLITZ", ratingHistory.FIDE_BLITZ],
    ] as const
  ).filter(([, series]) => series.length >= 2);

  // A person moved within an event (two rows) counts as one tournament; the
  // moved-out row stays listed below with its games (src/lib/event/moved-out.ts).
  const tournamentCount = countTournamentEntries(tournaments);
  const totalGames = tournaments.reduce((s, t) => s + t.totalGames, 0);
  const totalWins = tournaments.reduce((s, t) => s + t.wins, 0);
  const totalDraws = tournaments.reduce((s, t) => s + t.draws, 0);
  // Additive stats strip: rating tiles for anyone on a rating list, activity
  // tiles for anyone with tournaments here — a superset, not either/or.
  const statTiles = buildProfileStatTiles({
    ratings: currentRatings,
    dwzIndex,
    activity: {
      tournaments: tournamentCount,
      games: totalGames,
      wins: totalWins,
      draws: totalDraws,
    },
  });

  const initials = initialsOf(displayName);

  return (
    <div className="bg">
      {jsonLd && (
        <script
          type="application/ld+json"
          // Serialized with serializeJsonLd — escapes "<" so a name/club can
          // never close the script tag early.
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
        />
      )}
      {/* Identity strip: avatar + name + tags */}
      <div
        style={{
          padding: "32px",
          display: "grid",
          gridTemplateColumns: "auto 1fr",
          gap: 24,
          alignItems: "center",
          background: "var(--bg-surface)",
          borderBottom: "1px solid var(--bg-rule)",
        }}
      >
        <div
          className="bg-avatar lg"
          style={{
            width: 80,
            height: 80,
            fontSize: "1.75rem",
            background: "var(--bg-dark)",
          }}
          aria-hidden="true"
        >
          {initials || "?"}
        </div>
        <div style={{ minWidth: 0 }}>
          <h1
            style={{
              margin: 0,
              fontSize: "1.75rem",
              letterSpacing: "-.02em",
              fontWeight: 600,
              lineHeight: 1.1,
            }}
          >
            {displayName}
          </h1>
          <div
            style={{
              display: "flex",
              gap: 10,
              marginTop: 8,
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            {resolved.entry?.title && (
              <span className="bg-tag">{resolved.entry.title}</span>
            )}
            {resolved.entry?.club && (
              <span style={{ color: "var(--bg-ink2)", fontSize: "0.8125rem" }}>
                {resolved.entry.club}
              </span>
            )}
            {claimed ? (
              <span className="bg-tag ok">{t("claimedTag")}</span>
            ) : isUnclaimed ? (
              <span className="bg-tag warn">{t("unclaimedTag")}</span>
            ) : null}
            {rankChips.map((chip) => (
              <Link key={chip.scope} href={chip.href} className="bg-tag">
                {tRankings("rankChip", {
                  rank: chip.rank,
                  scope: chip.scopeName,
                })}
              </Link>
            ))}
            {percentileBadge && (
              <Link
                href={percentileBadge.href}
                className="bg-tag"
                title={tPercentile("hint", { type: percentileBadge.type })}
              >
                {percentileBadge.bracket === "ALL"
                  ? tPercentile("topShareAll", { share: percentileBadge.share })
                  : tPercentile("topShareBracket", {
                      share: percentileBadge.share,
                      bracket: percentileBadge.bracket,
                    })}
              </Link>
            )}
            {ageRankChip && (
              <span
                className="bg-tag"
                title={tRankings("ageRankHint", { year: ageRankChip.birthYear })}
              >
                {tRankings("ageRankChip", {
                  rank: ageRankChip.rank,
                  year: ageRankChip.birthYear,
                })}
              </span>
            )}
            {talentIndexBadge && (
              <Link
                href={talentIndexBadge.href}
                className="bg-tag"
                title={tTalentIndex("hint")}
              >
                {tTalentIndex("label", {
                  score: formatAgeAdjusted(talentIndexBadge.score),
                })}
              </Link>
            )}
            {perfGapChip && (
              <Link
                href={perfGapChip.href}
                className="bg-tag"
                title={tPerfGap("hint")}
              >
                {tPerfGap("label", {
                  gap: formatAgeAdjusted(perfGapChip.gap),
                  games: perfGapChip.games,
                })}
                {/* "the rating lags behind" only for a clear positive gap;
                    negative gaps render neutrally (underperformance is
                    information, not a badge of shame). */}
                {perfGapChip.gap >= 50 ? tPerfGap("lagging") : ""}
              </Link>
            )}
            {milestoneChip && (
              <Link
                href={milestoneChip.href}
                className="bg-tag"
                title={tMilestone("hint")}
              >
                {milestoneChip.censored
                  ? tMilestone("labelCensored", {
                      threshold: milestoneChip.threshold,
                      age: fmtMilestoneAge(milestoneChip.age),
                    })
                  : milestoneChip.pace !== null
                    ? tMilestone("label", {
                        threshold: milestoneChip.threshold,
                        age: fmtMilestoneAge(milestoneChip.age),
                        pct: milestoneChip.pace,
                      })
                    : tMilestone("labelReached", {
                        threshold: milestoneChip.threshold,
                        age: fmtMilestoneAge(milestoneChip.age),
                      })}
              </Link>
            )}
            <MoverChip chip={moverChip} />
            <CompareButton slug={slugOrId} />
          </div>
          <div style={{ marginTop: 12 }}>
            <PlayerShareBar url={shareUrl} qrSvg={qrSvg} shareText={shareText} />
          </div>
          {resolved.kind === "canonical" && resolved.profile.bio && (
            <p
              style={{
                marginTop: 10,
                color: "var(--bg-ink2)",
                fontSize: "0.8125rem",
                lineHeight: 1.55,
                maxWidth: 720,
              }}
            >
              {resolved.profile.bio}
            </p>
          )}
        </div>
      </div>

      {/* Stats strip */}
      <section
        aria-label="player stats"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
          background: "var(--bg-surface)",
          borderBottom: "1px solid var(--bg-rule)",
        }}
      >
        {statTiles.map((tile, i, arr) => (
          <div
            key={tile.id}
            style={{
              padding: "18px 24px",
              borderRight: i < arr.length - 1 ? "1px solid var(--bg-rule)" : "0",
            }}
          >
            <div
              style={{
                fontSize: "0.625rem",
                color: "var(--bg-muted)",
                letterSpacing: ".14em",
                textTransform: "uppercase",
                marginBottom: 6,
              }}
            >
              {tile.ns === "ratingLookup" ? tr(tile.labelKey) : t(tile.labelKey)}
            </div>
            <div
              style={{
                fontSize: "1.75rem",
                fontWeight: 600,
                letterSpacing: "-.02em",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {tile.value}
            </div>
          </div>
        ))}
      </section>

      {/* Unclaimed (stub / rating-list) claim banner */}
      {isUnclaimed && (
        <div style={{ padding: "16px 32px" }}>
          <div className="bg-form-card" style={{ marginBottom: 0 }}>
            <p style={{ margin: 0, fontSize: "0.8125rem" }}>
              {t("stubBanner")}{" "}
              {/* One such URL per player page: no href for crawlers (see UncrawledLink). */}
              <ClaimProfileLink profileKey={profileKey}>{t("claimCta")}</ClaimProfileLink>
            </p>
          </div>
        </div>
      )}

      {/* Badges */}
      {wallBadges.length > 0 && (
        <section style={{ padding: "20px 32px 0" }}>
          <h2 className="bg-h3 acc" style={{ marginBottom: 10 }}>
            {t("badges")}
          </h2>
          <BadgesWall badges={wallBadges} tournaments={tournaments} />
        </section>
      )}

      {/* Charts + lifetime stats (existing client components, still valuable).
          A rating-list profile has no game data, so these are omitted. */}
      {!isRatingList && (
        <div
          style={{
            padding: "24px 32px",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
            gap: 24,
          }}
        >
          {careerSeries.length >= 2 && <CareerDwzCard series={careerSeries} />}
          <LifetimeStatsCard
            bands={bands}
            colorBalance={colorBalance}
            topOpponents={opponentLeaderboard}
          />
        </div>
      )}

      {/* Career rating history from list imports — shown for ANY profile (incl.
          rating-list players who never played here) once a series has ≥2 points. */}
      {historyCards.length > 0 && (
        <div
          style={{
            padding: "24px 32px",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
            gap: 24,
          }}
        >
          {historyCards.map(([type, series]) => (
            <RatingHistoryCard key={type} ratingType={type} series={series} />
          ))}
        </div>
      )}

      {/* Jahrgang-percentile development ("talent curve") — one multi-line
          chart; renders only once some series has ≥2 points. */}
      {hasPercentileTrend(percentileHistory.series) && (
        <div style={{ padding: "0 32px 24px" }}>
          <PercentileHistoryCard
            series={percentileHistory.series}
            birthYear={percentileHistory.birthYear}
          />
        </div>
      )}

      {/* Tournament history */}
      <section style={{ padding: "0 32px 32px" }}>
        <h2 className="bg-h2" style={{ marginBottom: 14 }}>
          {t("tournamentHistory")}{" "}
          <span className="count">{tournamentCount}</span>
        </h2>
        {tournaments.length === 0 ? (
          <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem" }}>
            {t("noHistory")}
          </p>
        ) : (
          <div style={{ border: "1px solid var(--bg-rule)" }}>
            <table className="bg-table">
              <thead>
                <tr>
                  <th>{t("tournamentColumn")}</th>
                  <th>{t("dateColumn")}</th>
                  <th className="right">{t("gamesColumn")}</th>
                  <th className="right">{t("wdlColumn")}</th>
                </tr>
              </thead>
              <tbody>
                {tournaments.map((trn) => (
                  <tr key={trn.tournamentId + trn.playerId}>
                    <td style={{ fontWeight: 500 }}>
                      <Link
                        href={`/public/tournaments/${trn.tournamentId}`}
                        style={{
                          color: "inherit",
                          textDecoration: "none",
                          borderBottom: "1px dotted var(--bg-rule2)",
                        }}
                      >
                        {trn.tournamentName}
                      </Link>
                      {trn.movedTo && (
                        <div style={{ color: "var(--bg-muted)", fontSize: "0.75rem", fontWeight: 400 }}>
                          {tApi("playerMovedReason", { name: trn.movedTo.tournamentName })}
                        </div>
                      )}
                    </td>
                    <td
                      className="num"
                      style={{ color: "var(--bg-muted)", fontSize: "0.75rem" }}
                    >
                      {trn.tournamentDate
                        ? local.day(trn.tournamentDate)
                        : "—"}
                    </td>
                    <td className="num right">{trn.totalGames}</td>
                    <td className="num right">
                      {trn.wins} / {trn.draws} / {trn.losses}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Rivals & club mates — renders nothing when both lists are empty. */}
      <RivalsSection
        clubMates={rivals.clubMates}
        cohortRivals={rivals.cohortRivals}
        cohortBirthYear={rankingPerson?.birthYear}
      />

      {/* Embed-this-badge panel — omitted for identities the badge can't serve. */}
      {showEmbed && (
        <div style={{ padding: "0 32px 32px" }}>
          <EmbedSnippet
            slugOrId={badgeSlug}
            badgeUrl={buildBadgeUrl({ baseUrl, slugOrId: badgeSlug })}
            profileUrl={buildProfileUrl({ baseUrl, slugOrId: badgeSlug })}
            playerName={displayName}
            availableTypes={availableTypes}
          />
        </div>
      )}
    </div>
  );
}
