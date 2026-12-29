/**
 * Fixture lists of a league (docs/plans/team-leagues.md, Phase 3): the
 * matches of one team (its division) and of one club (every team of the club
 * across the season's divisions), each with its effective date and venue
 * (`effectiveMatchFacts`), and the conflict notices a director wants to see
 * before the season starts:
 *
 * - `VENUE_CLASH`: two home matches of one club at the same venue and the
 *   same time (a notice only — a club may have the room for both);
 * - `TEAM_TWICE_ON_DAY`: one team plays twice on one day.
 *
 * Notices never refuse anything. Pure.
 */
import { matchFactsJson, type EffectiveMatchFacts, type RemarksScope } from "./match-facts";
import { reportAwaitsApproval } from "./match-decided";

export interface FixtureTeam {
  id: string;
  name: string;
  leagueClubId: string | null;
}

/** One match of a fixture list. */
export interface Fixture {
  teamPairingId: string;
  tournamentId: string;
  tournamentName: string;
  /** The division's public web address (null: none; links use the id). */
  tournamentSlug?: string | null;
  roundNumber: number;
  home: FixtureTeam;
  /** null: a bye. */
  away: FixtureTeam | null;
  homeScore: number;
  awayScore: number;
  /** Every board between two players has a result. */
  decided: boolean;
  facts: EffectiveMatchFacts;
  /** The match report's status (team leagues, Phase 5); absent: not read. */
  reportStatus?: string;
  /**
   * The public may see the result (`reportReleased`: no captain report or an
   * approved one, or the division releases results before approval).
   * Absent: released.
   */
  released?: boolean;
  /** League WTO port, phase 5 (SVW WTO § 8 (2)): a struck team's match — never played, counted for nobody. */
  struck?: boolean;
}

/** Fixtures in calendar order: by date (no date last), then round, then division. */
export function sortFixtures<F extends Fixture>(fixtures: readonly F[]): F[] {
  return [...fixtures].sort((a, b) => {
    const ta = a.facts.at?.getTime();
    const tb = b.facts.at?.getTime();
    if (ta !== undefined && tb !== undefined && ta !== tb) return ta - tb;
    if (ta !== undefined && tb === undefined) return -1;
    if (ta === undefined && tb !== undefined) return 1;
    return a.roundNumber - b.roundNumber || a.tournamentName.localeCompare(b.tournamentName, "de") || a.teamPairingId.localeCompare(b.teamPairingId);
  });
}

/** The matches of one team, byes included, in calendar order. */
export function teamFixtures<F extends Fixture>(fixtures: readonly F[], teamId: string): F[] {
  return sortFixtures(fixtures.filter((f) => f.home.id === teamId || f.away?.id === teamId));
}

/**
 * The matches of a club's teams in calendar order; `homeOnly`: the matches
 * its teams play at home (a match two of its teams play against each other
 * counts once).
 */
export function clubFixtures<F extends Fixture>(fixtures: readonly F[], clubId: string, opts: { homeOnly?: boolean } = {}): F[] {
  return sortFixtures(
    fixtures.filter((f) =>
      opts.homeOnly
        ? f.home.leagueClubId === clubId && f.away !== null
        : f.home.leagueClubId === clubId || f.away?.leagueClubId === clubId,
    ),
  );
}

/** The calendar day of a date in a time zone (default: the leagues' own, Europe/Berlin). */
export function dayKey(at: Date, timeZone = "Europe/Berlin"): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export type FixtureNotice =
  | { code: "VENUE_CLASH"; clubId: string; venueName: string; at: string; teamPairingIds: string[] }
  | { code: "TEAM_TWICE_ON_DAY"; teamId: string; day: string; teamPairingIds: string[] };

/**
 * The conflict notices of a set of fixtures (a club's, a division's, a
 * season's). Byes are no match; a match without a date has no conflict.
 */
export function fixtureNotices(fixtures: readonly Fixture[], timeZone = "Europe/Berlin"): FixtureNotice[] {
  const notices: FixtureNotice[] = [];
  const venueSlots = new Map<string, Fixture[]>();
  const teamDays = new Map<string, Fixture[]>();
  for (const f of fixtures) {
    if (!f.away || !f.facts.at) continue;
    const clubId = f.facts.hostClubId ?? f.home.leagueClubId;
    if (clubId && f.facts.venue) {
      const key = `${clubId}|${f.facts.venueId ?? f.facts.venue.name}|${f.facts.at.toISOString()}`;
      venueSlots.set(key, [...(venueSlots.get(key) ?? []), f]);
    }
    const day = dayKey(f.facts.at, timeZone);
    for (const team of [f.home, f.away]) {
      const key = `${team.id}|${day}`;
      teamDays.set(key, [...(teamDays.get(key) ?? []), f]);
    }
  }
  for (const [key, list] of venueSlots) {
    // A central round brings every match of a round to one venue on purpose.
    const notCentral = list.filter((f) => !f.facts.central);
    if (notCentral.length < 2) continue;
    notices.push({
      code: "VENUE_CLASH",
      clubId: key.split("|")[0],
      venueName: notCentral[0].facts.venue!.name,
      at: notCentral[0].facts.at!.toISOString(),
      teamPairingIds: notCentral.map((f) => f.teamPairingId),
    });
  }
  for (const [key, list] of teamDays) {
    if (list.length < 2) continue;
    const [teamId, day] = key.split("|");
    notices.push({ code: "TEAM_TWICE_ON_DAY", teamId, day, teamPairingIds: list.map((f) => f.teamPairingId) });
  }
  return notices;
}

/**
 * A fixture as JSON (the API, the public pages). `publicView`: a result the
 * division does not release yet (a captain's report awaiting the director,
 * `released: false`) is left out — no score, not decided — and marked
 * `awaitingApproval` (Phase 5). A public view never carries the raw report
 * status (Phase 6 review m7: ENTERED / CONFIRMED / DISPUTED would tell the
 * public that a result is disputed, or that a held one exists): only what the
 * pages show — `awaitingApproval` and `unconfirmed`.
 */
export function fixtureJson(f: Fixture, opts: { remarks?: RemarksScope; publicView?: boolean } = {}) {
  const hidden = opts.publicView === true && f.released === false;
  return {
    teamPairingId: f.teamPairingId,
    tournamentId: f.tournamentId,
    tournamentName: f.tournamentName,
    tournamentSlug: f.tournamentSlug ?? null,
    roundNumber: f.roundNumber,
    home: f.home,
    away: f.away,
    homeScore: hidden ? null : f.homeScore,
    awayScore: hidden ? null : f.awayScore,
    decided: hidden ? false : f.decided,
    // Dashboard and authenticated routes only (Phase 6 review m7).
    reportStatus: opts.publicView === true ? null : (f.reportStatus ?? null),
    awaitingApproval: hidden,
    // Phase 5 review M1: a captain's result shown before the director's
    // approval is marked "unconfirmed" (`reportVisibility`).
    unconfirmed: !hidden && reportAwaitsApproval(f.reportStatus),
    ...(f.struck ? { struck: true as const } : {}),
    facts: matchFactsJson(f.facts, opts),
  };
}
export type FixtureJson = ReturnType<typeof fixtureJson>;
