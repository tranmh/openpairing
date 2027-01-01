import { LISTED_TOURNAMENT_WHERE, WHOLE_STATUS_SELECT, wholeStatus } from "@/lib/main-tournament/where";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { resolveArbiter } from "@/lib/public/resolve-arbiter";
import { getArbiterTournamentWhere } from "@/lib/arbiter/aggregate";
import { generateQRCodeSVG } from "@/lib/qr";
import { ArbiterHeader } from "@/components/arbiter/arbiter-header";
import { ArbiterStats } from "@/components/arbiter/arbiter-stats";
import { ArbiterTournamentGrid } from "@/components/arbiter/arbiter-tournament-grid";
import { ArbiterAliasesPanel } from "@/components/arbiter/arbiter-aliases-panel";
import { ArbiterClubsLine } from "@/components/arbiter/arbiter-clubs-line";
import { ArbiterStubBanner } from "@/components/arbiter/arbiter-stub-banner";
import { ArbiterQrButton } from "@/components/arbiter/arbiter-qr-button";
import { Calendar, Rss } from "lucide-react";
import type {
  ArbiterPayload,
  CanonicalArbiter,
  StubArbiter,
} from "@/components/arbiter/types";
import type { TournamentListResponse } from "@/lib/landing/types";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { ARBITER_STATS_PLAYER_SELECT, buildArbiterStats } from "@/lib/arbiter/stats";

async function getOrigin(): Promise<string> {
  const hdrs = await headers();
  const proto = hdrs.get("x-forwarded-proto") ?? "http";
  const host = hdrs.get("host") ?? "localhost:3000";
  return `${proto}://${host}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("arbiterProfile");
  const tPage = await getTranslations("pageTitle");
  const resolved = await resolveArbiter(slugOrId);
  if (!resolved) {
    return { title: t("notFound.title") };
  }
  const displayName =
    resolved.kind === "canonical"
      ? resolved.user.name
      : resolved.alias.rawNames[0] ?? resolved.alias.normalizedName;

  return {
    title: buildPageTitle({ page: tPage("arbiterProfile"), contexts: [displayName] }),
    description: t("metaDescription", { name: displayName }),
    robots:
      resolved.kind === "stub"
        ? { index: false, follow: true }
        : { index: true, follow: true },
    openGraph: {
      title: t("title", { name: displayName }),
      description: t("metaDescription", { name: displayName }),
      type: "profile",
    },
  };
}

export default async function PublicArbiterPage({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}) {
  const { slugOrId } = await params;
  const resolved = await resolveArbiter(slugOrId);
  if (!resolved) notFound();

  // An old link (pre-D5.8 key, "hans-wei") moves to the current key ("hans-weiss").
  if (resolved.kind === "stub") {
    const key = resolved.alias.normalizedName;
    if (key !== slugOrId && encodeURIComponent(key).toLowerCase() !== slugOrId.toLowerCase()) {
      permanentRedirect(`/public/arbiters/${encodeURIComponent(key)}`);
    }
  }

  const scope =
    resolved.kind === "canonical"
      ? { kind: "canonical" as const, userId: resolved.user.id }
      : { kind: "stub" as const, aliasId: resolved.alias.id };

  // Published tournaments only, as the page's API routes.
  const arbiterWhere = { AND: [await getArbiterTournamentWhere(scope), LISTED_TOURNAMENT_WHERE] };

  // Aggregate stats and the first page of tournaments — initial-render data
  // for the server component.
  const [tournamentsAll, players, gamesCount, teamGamesCount, aliasesForUser] =
    await Promise.all([
      db.tournament.findMany({
        where: arbiterWhere,
        select: {
          id: true,
          federation: true,
          dateFrom: true,
          organizer: true,
          _count: { select: { players: true } },
        },
      }),
      db.player.findMany({
        where: { tournament: arbiterWhere },
        select: ARBITER_STATS_PLAYER_SELECT,
      }),
      db.pairing.count({ where: { round: { tournament: arbiterWhere } } }),
      db.boardPairing.count({
        where: { teamPairing: { round: { tournament: arbiterWhere } } },
      }),
      resolved.kind === "canonical"
        ? db.arbiterAlias.findMany({
            where: { userId: resolved.user.id },
            select: { id: true, normalizedName: true, rawNames: true },
            orderBy: { normalizedName: "asc" },
          })
        : Promise.resolve([]),
    ]);

  // A player moved within an event counts once (src/lib/arbiter/stats.ts).
  const stats = buildArbiterStats({
    tournaments: tournamentsAll,
    players,
    totalGames: gamesCount + teamGamesCount,
  });

  // First page of the grid — same shape as /api/public/arbiters/[slugOrId]/tournaments.
  const PAGE_SIZE = 12;
  const [items, total] = await Promise.all([
    db.tournament.findMany({
      where: arbiterWhere,
      orderBy: { dateFrom: { sort: "desc", nulls: "last" } },
      take: PAGE_SIZE,
      select: {
        id: true,
        name: true,
        type: true,
        status: true,
        ...WHOLE_STATUS_SELECT,
        location: true,
        latitude: true,
        longitude: true,
        dateFrom: true,
        dateTo: true,
        rounds: true,
        publicSlug: true,
        registrationOpen: true,
        registrationDeadline: true,
        timeControlType: true,
        federation: true,
        organizer: true,
        heroImageUrl: true,
        _count: { select: { players: true } },
        event: { select: { id: true, name: true, publicSlug: true } },
      },
    }),
    db.tournament.count({ where: arbiterWhere }),
  ]);

  const initial: TournamentListResponse = {
    items: items.map((t) => ({
      id: t.id,
      name: t.name,
      type: t.type,
      status: wholeStatus(t),
      location: t.location,
      latitude: t.latitude,
      longitude: t.longitude,
      dateFrom: t.dateFrom?.toISOString() ?? null,
      dateTo: t.dateTo?.toISOString() ?? null,
      rounds: t.rounds,
      publicSlug: t.publicSlug,
      registrationOpen: t.registrationOpen,
      registrationDeadline: t.registrationDeadline?.toISOString() ?? null,
      timeControlType: t.timeControlType,
      federation: t.federation,
      organizer: t.organizer,
      heroImageUrl: t.heroImageUrl,
      playerCount: t._count.players,
      event: t.event,
    })),
    total,
    page: 1,
    pageSize: PAGE_SIZE,
    facets: { byType: {}, byStatus: {} },
  };

  // Convert the resolver shape into the wire-friendly shape used by client components.
  const arbiterPayload: ArbiterPayload =
    resolved.kind === "canonical"
      ? toCanonicalPayload(resolved.user, aliasesForUser)
      : toStubPayload(resolved.alias);

  const origin = await getOrigin();
  const profileUrl = `${origin}/public/arbiters/${
    arbiterPayload.kind === "canonical"
      ? arbiterPayload.publicSlug ?? arbiterPayload.id
      : arbiterPayload.normalizedName
  }`;
  const qrSvg = await generateQRCodeSVG(profileUrl);

  const t = await getTranslations("arbiterProfile");

  const displayName =
    arbiterPayload.kind === "canonical"
      ? arbiterPayload.name
      : arbiterPayload.rawNames[0] ?? arbiterPayload.normalizedName;

  const basePath = `/public/arbiters/${slugOrId}`;
  const icalUrl = `/api/public/arbiters/${encodeURIComponent(slugOrId)}/tournaments.ics`;
  const rssUrl = `/api/public/arbiters/${encodeURIComponent(slugOrId)}/tournaments.rss`;

  return (
    <div data-testid="arbiter-profile">
      <ArbiterHeader arbiter={arbiterPayload} earliestYear={stats.earliestYear} />

      <div
        style={{
          padding: "16px 32px 0",
          display: "flex",
          gap: 10,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <ArbiterQrButton url={profileUrl} qrSvg={qrSvg} />
        <a
          href={icalUrl}
          className="bg-btn ghost sm"
          style={{ textDecoration: "none" }}
        >
          <Calendar className="size-4" aria-hidden="true" />
          <span>{t("header.ical")}</span>
        </a>
        <a
          href={rssUrl}
          className="bg-btn ghost sm"
          style={{ textDecoration: "none" }}
        >
          <Rss className="size-4" aria-hidden="true" />
          <span>{t("header.rss")}</span>
        </a>
      </div>

      {arbiterPayload.kind === "stub" && (
        <div style={{ padding: "16px 32px 0" }}>
          <ArbiterStubBanner displayName={displayName} />
        </div>
      )}

      <ArbiterStats stats={stats} />

      {arbiterPayload.kind === "canonical" && arbiterPayload.aliases.length > 0 && (
        <div style={{ padding: "24px 32px 0" }}>
          <ArbiterAliasesPanel aliases={arbiterPayload.aliases} />
        </div>
      )}

      <section
        aria-labelledby="tournaments-heading"
        style={{ padding: "24px 32px" }}
      >
        <h2
          id="tournaments-heading"
          className="bg-h2"
          style={{ marginBottom: 14 }}
        >
          {arbiterPayload.kind === "stub"
            ? t("stub.tournamentsHeading")
            : t("discovery.tournamentsHeading")}
        </h2>
        {total === 0 ? (
          <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem" }}>
            {t("discovery.noTournamentsYet")}
          </p>
        ) : (
          <ArbiterTournamentGrid
            slugOrId={slugOrId}
            initial={initial}
            basePath={basePath}
          />
        )}
      </section>

      {stats.organisers.length > 0 && (
        <div style={{ padding: "0 32px 24px" }}>
          <ArbiterClubsLine organisers={stats.organisers} />
        </div>
      )}
    </div>
  );
}

type ResolvedCanonical = Extract<
  NonNullable<Awaited<ReturnType<typeof resolveArbiter>>>,
  { kind: "canonical" }
>;

function toCanonicalPayload(
  user: ResolvedCanonical["user"],
  aliases: { id: string; normalizedName: string; rawNames: string[] }[]
): CanonicalArbiter {
  return {
    kind: "canonical",
    id: user.id,
    name: user.name,
    publicSlug: user.publicSlug,
    arbiterTitle: user.arbiterTitle,
    arbiterFederation: user.arbiterFederation,
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    bannerUrl: user.bannerUrl,
    accentColor: user.accentColor,
    socialLinks: (user.socialLinks ?? null) as CanonicalArbiter["socialLinks"],
    aliases,
  };
}

function toStubPayload(alias: {
  id: string;
  normalizedName: string;
  rawNames: string[];
}): StubArbiter {
  return {
    kind: "stub",
    aliasId: alias.id,
    normalizedName: alias.normalizedName,
    rawNames: alias.rawNames,
  };
}
