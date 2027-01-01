import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { standingsTables } from "@/components/hall/print-tables";
import { ClubHeader } from "@/components/league/club-area/club-header";
import { EventFacts } from "@/components/league/club-area/event-facts";
import { checkTournamentReadAccess } from "@/lib/auth-helpers";
import { loadClubEvent } from "@/lib/club-rating/club-events";
import { PublicMatchView } from "@/components/match-format/public-match";
import { loadPublicBracket, publicMatchOf } from "@/lib/knockout/load-public-bracket";
import { loadPrintStandings } from "@/lib/hall/load-print";
import { projectorRows } from "@/lib/hall/projector-rows";
import { getPairingsSnapshot } from "@/lib/kiosk/snapshots";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { isKnockoutTournament } from "@/lib/tournament-types";
import { clubPageAccess } from "../../_access";

type Params = Promise<{ clubId: string; tournamentId: string }>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("clubRating");
  return { title: buildPageTitle({ page: t("tournaments") }) };
}

/** A club tournament for the club's members: pairings, table and participants, also when it is on no public page. */
export default async function ClubTournamentPage({ params, searchParams }: { params: Params; searchParams: Promise<{ round?: string }> }) {
  const { clubId, tournamentId } = await params;
  const { round: roundParam } = await searchParams;
  const access = await clubPageAccess(clubId, `/tournaments/${tournamentId}`);
  const event = await loadClubEvent(clubId, tournamentId);
  if (!event) notFound();
  const wanted = /^\d{1,3}$/.test(roundParam ?? "") ? Number(roundParam) : undefined;
  const [snapshot, standings, manage] = await Promise.all([
    event.held || event.isMatch ? null : getPairingsSnapshot(tournamentId, wanted, { everyStage: true }),
    event.held || isKnockoutTournament(event.type) ? null : loadPrintStandings(tournamentId),
    checkTournamentReadAccess(access.role, access.userId, tournamentId, event.createdById),
  ]);
  const tc = await getTranslations("common");
  const tk = await getTranslations("kiosk");
  const tn = await getTranslations("nav");
  const tl = await getTranslations("landing");
  const ts = await getTranslations("standings");
  const tcl = await getTranslations("clubs");
  const td = await getTranslations("dwzArchive");
  const tp = await getTranslations("leaguePublic");
  const group = (name: string) => `${tc("group")} ${name}`;
  const separator = (await getFormat()).score(1.5).charAt(1);
  const paired = snapshot && snapshot.variant !== "empty" ? snapshot : null;
  const all = standings
    ? standingsTables(standings, {
        rank: ts("rank"),
        name: tc("name"),
        club: tc("club"),
        elo: tcl("colElo"),
        rating: tc("rating"),
        averageRating: ts("avgRtg"),
        points: tc("score"),
        matchPoints: ts("mp"),
        gamePoints: ts("gp"),
        withdrawn: ts("withdrawn"),
        group,
      })
    : [];
  // A column that says the same of everybody (the club itself, no rating at all) tells the members nothing.
  const tables = all.map((table) => {
    const keep = table.columns.map((c) => !([tc("club"), tcl("colElo"), tc("rating")].includes(c.label) && new Set(all.flatMap((x) => x.rows.map((r) => r[x.columns.findIndex((y) => y.label === c.label)]))).size <= 1));
    return { ...table, columns: table.columns.filter((_, i) => keep[i]), rows: table.rows.map((r) => r.filter((_, i) => keep[i])) };
  });

  return (
    <ContentWrapper>
      <ClubHeader access={access} active="tournaments" />
      <h2 className="text-xl font-bold">{event.name}</h2>
      <p className="mb-4">
        <EventFacts event={event} />
      </p>
      <p className="mb-6 flex flex-wrap gap-2">
        {manage && (
          <Link href={`/tournaments/${event.id}`} className="bg-btn sm acc" data-testid="club-event-manage">
            {tl("viewTournament")}
          </Link>
        )}
        {event.visibility === "PUBLISHED" && (
          <Link href={`/public/tournaments/${event.publicSlug ?? event.id}`} className="bg-btn sm ghost">
            {tn("viewPublic")}
          </Link>
        )}
      </p>
      {event.isMatch && (
        <section className="bg-form-card">
          <PublicMatchView match={publicMatchOf(await loadPublicBracket(tournamentId))} />
        </section>
      )}
      {!event.held && !event.isMatch && (
        <section className="bg-form-card" aria-labelledby="event-pairings">
          <h2 id="event-pairings">{tk("viewPairings")}</h2>
          {!paired ? (
            <p className="text-sm text-muted-foreground">{tk("noPairingsYet")}</p>
          ) : (
            <>
              <nav className="mb-3 flex flex-wrap items-center gap-2 text-sm" aria-label={tc("round")}>
                {tc("round")}
                {paired.availableRounds.map(({ roundNumber: r }) => (
                  <Link key={r} href={`?round=${r}`} className={r === paired.round ? "bg-btn sm" : "bg-btn sm ghost"} aria-current={r === paired.round ? "page" : undefined}>
                    {r}
                  </Link>
                ))}
              </nav>
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="club-event-pairings">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      {[tc("board"), paired.variant === "team" ? tc("home") : tc("white"), paired.variant === "team" ? tc("away") : tc("black"), tc("result")].map((h) => (
                        <th key={h} className="py-1 pr-2 font-normal">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {projectorRows(paired, separator, group).map((r) =>
                      r.kind === "group" ? (
                        <tr key={r.id}>
                          <th colSpan={4} className="pt-3 pb-1 text-left">
                            {r.name}
                          </th>
                        </tr>
                      ) : (
                        <tr key={r.id} className="border-b last:border-0">
                          <td className="w-16 py-1 pr-2 tabular-nums">{r.black ? r.board : "–"}</td>
                          <td className="py-1 pr-2">{r.white}</td>
                          <td className="py-1 pr-2">{r.black ?? tk("bye")}</td>
                          <td className="w-24 py-1 font-semibold whitespace-nowrap tabular-nums">{r.result ?? "–"}</td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}
      {standings && tables.length > 0 && (
        <section className="bg-form-card" aria-labelledby="event-standings">
          <h2 id="event-standings">
            {tk("viewStandings")} {tp("afterRoundShort", { round: standings.round })}
          </h2>
          {tables.map((table, i) => (
            <div key={i} className="mb-4 overflow-x-auto">
              {table.title && <p className="mb-1 font-medium">{table.title}</p>}
              <table className="w-full text-sm tabular-nums" data-testid="club-event-standings">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    {table.columns.map((c, j) => (
                      <th key={j} className={`py-1 pr-3 font-normal ${c.align === "end" ? "text-right" : ""}`}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, j) => (
                    <tr key={j} className="border-b last:border-0">
                      {row.map((cell, k) => (
                        <td key={k} className={`py-1 pr-3 ${table.columns[k].align === "end" ? "text-right" : ""} ${table.columns[k].bold ? "font-medium" : ""}`}>
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      )}
      {!event.held && (
        <section className="bg-form-card" aria-labelledby="event-players">
          <h2 id="event-players">
            {td("colPlayers")} ({event.players.length})
          </h2>
          <ul className="grid gap-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {event.players.map((p) => (
              <li key={p.id}>{p.active ? p.name : `${p.name} (${ts("withdrawn")})`}</li>
            ))}
          </ul>
        </section>
      )}
    </ContentWrapper>
  );
}
