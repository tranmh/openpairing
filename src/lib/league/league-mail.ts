/**
 * The mails of the captain workflow (docs/plans/team-leagues.md, Phase 5):
 * an invitation to become a team official / club admin, "an entry awaits
 * your confirmation" to the other team's officials (every role, the mail
 * recipients included), and the director's decision on a late squad entry
 * (league WTO port, phase 3). One mail per normalized address
 * (`groupByNormalizedEmail`); sent through `sendEmail` (the offline profile
 * sends none; without SMTP_HOST the mail is logged, not sent). Fire-and-forget
 * after the commit: a mail failure never fails the request.
 */
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/email-templates";
import { getEmailTranslations } from "@/lib/email/locale";
import { groupByNormalizedEmail } from "@/lib/notify/recipient-groups";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clubTeamDisplayName } from "./clubs";
import { loadTeamOfficialEmails } from "./officials";

const BASE_STYLE = "font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1a1a1a;";
const BUTTON_STYLE = "display: inline-block; padding: 12px 24px; background-color: #18181b; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 500;";

function mailHtml(title: string, paragraphs: readonly string[], button: { href: string; label: string } | null, footer?: string): string {
  return `<div style="${BASE_STYLE}"><h2>${escapeHtml(title)}</h2>${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}${
    button ? `<p style="text-align: center; margin: 32px 0;"><a href="${escapeHtml(button.href)}" style="${BUTTON_STYLE}">${escapeHtml(button.label)}</a></p>` : ""
  }${footer ? `<p style="color: #666; font-size: 14px;">${escapeHtml(footer)}</p>` : ""}</div>`;
}

/** The invitation link (the raw token: only in this mail). */
export function leagueInviteUrl(token: string): string {
  return `${getServerBaseUrl()}/league/invite/${encodeURIComponent(token)}`;
}

/** An invitation mail: who invites, to which team / club, as what. */
export async function sendLeagueInviteMail(input: {
  to: string;
  token: string;
  locale: string;
  inviterName: string;
  /** The team ("SK Nord II, Kreisliga 2026/27") or club the invitation is for. */
  targetLabel: string;
  role: string;
}): Promise<void> {
  try {
    const t = await getEmailTranslations(input.locale, "leagueMail");
    const role = t(`role.${input.role}`);
    const html = mailHtml(
      t("inviteTitle"),
      [t("inviteBody", { inviter: input.inviterName, target: input.targetLabel, role }), t("inviteAction")],
      { href: leagueInviteUrl(input.token), label: t("inviteButton") },
      t("inviteExpiry"),
    );
    await sendEmail({ to: input.to, subject: t("inviteSubject", { target: input.targetLabel }), html });
  } catch (err) {
    console.error("[league-mail] invitation mail failed", err);
  }
}

/**
 * An invitation was accepted (Phase 5 review M7): its inviter hears who
 * accepted it, as what, for which team / club — one mail. The invitation
 * itself went to the invited address; this tells the inviter it landed (or
 * that someone they did not expect holds the grant now).
 */
export async function sendInviteAcceptedMail(input: {
  to: string;
  locale: string;
  acceptedBy: string;
  targetLabel: string;
  role: string;
}): Promise<void> {
  try {
    const t = await getEmailTranslations(input.locale, "leagueMail");
    const role = t(`role.${input.role}`);
    const html = mailHtml(t("acceptedTitle"), [t("acceptedBody", { name: input.acceptedBy, target: input.targetLabel, role }), t("acceptedAction")], null);
    await sendEmail({ to: input.to, subject: t("acceptedSubject", { name: input.acceptedBy, target: input.targetLabel }), html });
  } catch (err) {
    console.error("[league-mail] acceptance mail failed", err);
  }
}

/**
 * A captain entered a match's results: the other team's officials (every
 * role) hear that the entry awaits their confirmation, one mail per address.
 */
export async function sendReportAwaitsConfirmationMails(input: {
  matchId: string;
  /** The team that has to confirm (the side that did not enter). */
  confirmingTeamId: string;
  homeName: string;
  awayName: string;
  score: string;
  divisionName: string;
  roundNumber: number;
  locale: string;
}): Promise<number> {
  try {
    const recipients = await loadTeamOfficialEmails(db, [input.confirmingTeamId]);
    const groups = groupByNormalizedEmail(recipients.map((r) => ({ ...r, preferredLocale: input.locale })));
    const url = `${getServerBaseUrl()}/league/my/teams/${encodeURIComponent(input.confirmingTeamId)}/matches/${encodeURIComponent(input.matchId)}`;
    for (const g of groups) {
      const t = await getEmailTranslations(g.locale, "leagueMail");
      const match = `${input.homeName} – ${input.awayName}`;
      const html = mailHtml(
        t("awaitsTitle"),
        [t("awaitsBody", { match, score: input.score, division: input.divisionName, round: input.roundNumber }), t("awaitsAction")],
        { href: url, label: t("awaitsButton") },
      );
      await sendEmail({ to: g.email, subject: t("awaitsSubject", { match }), html });
    }
    return groups.length;
  } catch (err) {
    console.error("[league-mail] confirmation mail failed for match", input.matchId, err);
    return 0;
  }
}

/** Decision mails per late entry and hour (an approval revised once or twice still mails; a toggle loop does not). */
export const LATE_ENTRY_MAILS_PER_ENTRY_HOUR = 3;

/**
 * The director decided on a late entry (league WTO port, phase 3; SVW WTO
 * § 12 (2); the mails are a product decision, not a WTO rule):
 * - approved: every official (every role, the mail recipients included) of
 *   every team of the divisions the entry's teams play in hears who now
 *   plays for which team — the opponents learn of the new player;
 * - rejected: the admins of the entry's club.
 * One mail per normalized address, in the acting director's language (users
 * keep no language of their own; the report mail does the same). Rate
 * limited per entry; fire-and-forget after the commit.
 */
export async function notifyLateEntryDecision(input: {
  eventId: string;
  entryId: string;
  decision: "APPROVED" | "REJECTED";
  locale: string;
}): Promise<number> {
  try {
    const allowed = (await consumeRateLimit(`league-late-entry:${input.entryId}`, LATE_ENTRY_MAILS_PER_ENTRY_HOUR, 60 * 60 * 1000)).allowed;
    if (!allowed) return 0;
    const entry = await db.squadEntry.findUnique({
      where: { id: input.entryId },
      select: { name: true, teamNumber: true, reserveTeamNumber: true, leagueClubId: true, leagueClub: { select: { name: true, shortName: true } } },
    });
    if (!entry) return 0;
    const numbers = [entry.teamNumber, entry.reserveTeamNumber].filter((n): n is number => n !== null);
    const clubTeams = await db.team.findMany({
      where: { leagueClubId: entry.leagueClubId, clubTeamNumber: { in: numbers }, tournament: { eventId: input.eventId, isTestCopy: false } },
      select: { name: true, tournamentId: true },
    });
    const teamNames = clubTeams.map((t) => t.name).join(", ") || clubTeamDisplayName(entry.leagueClub, entry.teamNumber ?? entry.reserveTeamNumber);
    let recipients: { email: string; name: string }[];
    if (input.decision === "APPROVED") {
      const divisionIds = [...new Set(clubTeams.map((t) => t.tournamentId))];
      const teams = divisionIds.length ? await db.team.findMany({ where: { tournamentId: { in: divisionIds } }, select: { id: true } }) : [];
      recipients = await loadTeamOfficialEmails(db, teams.map((t) => t.id));
    } else {
      const admins = await db.clubOfficial.findMany({
        where: { clubId: entry.leagueClubId, role: "CLUB_ADMIN" },
        select: { user: { select: { email: true, name: true } } },
      });
      recipients = admins.map((a) => ({ email: a.user.email, name: a.user.name }));
    }
    const groups = groupByNormalizedEmail(recipients.map((r) => ({ ...r, preferredLocale: input.locale })));
    const key = input.decision === "APPROVED" ? "lateApproved" : "lateRejected";
    for (const g of groups) {
      const t = await getEmailTranslations(g.locale, "leagueMail");
      const params = { name: entry.name, team: teamNames };
      const html = mailHtml(t(`${key}Title`), [t(`${key}Body`, params)], null);
      await sendEmail({ to: g.email, subject: t(`${key}Subject`, params), html });
    }
    return groups.length;
  } catch (err) {
    console.error("[league-mail] late-entry mail failed for entry", input.entryId, err);
    return 0;
  }
}

/**
 * The directors of a division (league WTO port, phase 4): its owner and its
 * collaborators (both permissions — the operations tier runs the match days).
 */
export async function loadDivisionDirectorEmails(tournamentId: string): Promise<{ email: string; name: string }[]> {
  const t = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { createdBy: { select: { email: true, name: true } }, collaborators: { select: { user: { select: { email: true, name: true } } } } },
  });
  if (!t) return [];
  return [t.createdBy, ...t.collaborators.map((c) => c.user)].filter((u) => typeof u.email === "string" && u.email !== "");
}

/** The director's page of a division's pairings (the match card and the lineup dialog). */
function divisionPairingsUrl(tournamentId: string, roundNumber: number): string {
  return `${getServerBaseUrl()}/tournaments/${encodeURIComponent(tournamentId)}/pairings?round=${roundNumber}`;
}

/** Lineup-findings mails per match and hour (a captain changing the lineup again does not mail each time). */
export const LINEUP_FINDINGS_MAILS_PER_MATCH_HOUR = 3;

/**
 * A captain's lineup breaks rules (league WTO port, phase 4; SVW WTO § 15 (3)
 * / (4): the match is played and the director corrects it afterwards): the
 * division's directors hear which rules, on which boards — names as the
 * lineup shows them, nothing else of the player. `held`: the division holds
 * such a lineup for the director (violation mode HOLD) instead of building
 * the boards. One mail per normalized address, rate limited per match; no
 * mail without findings.
 */
export async function sendLineupFindingsMail(input: {
  tournamentId: string;
  divisionName: string;
  matchId: string;
  roundNumber: number;
  match: string;
  team: string;
  findings: readonly { rule: string; board: number | null; name: string | null }[];
  held: boolean;
  locale: string;
}): Promise<number> {
  if (input.findings.length === 0) return 0;
  try {
    const allowed = (await consumeRateLimit(`league-lineup-findings:${input.matchId}`, LINEUP_FINDINGS_MAILS_PER_MATCH_HOUR, 60 * 60 * 1000)).allowed;
    if (!allowed) return 0;
    const recipients = await loadDivisionDirectorEmails(input.tournamentId);
    const groups = groupByNormalizedEmail(recipients.map((r) => ({ ...r, preferredLocale: input.locale })));
    for (const g of groups) {
      const t = await getEmailTranslations(g.locale, "leagueMail");
      const tRule = await getEmailTranslations(g.locale, "lineups");
      const lines = input.findings.map((f) =>
        t("findingLine", { rule: tRule(`rule.${f.rule}`), board: f.board ?? 0, name: f.name ?? "–" }),
      );
      const params = { match: input.match, team: input.team, division: input.divisionName, round: input.roundNumber };
      const html = mailHtml(
        t("findingsTitle"),
        [t("findingsBody", params), ...lines, t(input.held ? "findingsHeld" : "findingsWarn")],
        { href: divisionPairingsUrl(input.tournamentId, input.roundNumber), label: t("findingsButton") },
      );
      await sendEmail({ to: g.email, subject: t("findingsSubject", params), html });
    }
    return groups.length;
  } catch (err) {
    console.error("[league-mail] lineup-findings mail failed for match", input.matchId, err);
    return 0;
  }
}

/**
 * A captain reported a match's result in a division whose report needs no
 * confirmation by the other side (league WTO port, phase 4,
 * `leagueReportMode`): DIRECT — the other team's officials hear that the
 * result counts and that they may dispute it; DIRECTOR — the division's
 * directors hear that it awaits their approval. One mail per address.
 */
export async function sendReportReportedMails(input: {
  mode: "DIRECT" | "DIRECTOR";
  tournamentId: string;
  matchId: string;
  /** DIRECT: the team that may dispute (the side that did not report). */
  otherTeamId: string;
  homeName: string;
  awayName: string;
  score: string;
  divisionName: string;
  roundNumber: number;
  locale: string;
}): Promise<number> {
  try {
    const recipients =
      input.mode === "DIRECT" ? await loadTeamOfficialEmails(db, [input.otherTeamId]) : await loadDivisionDirectorEmails(input.tournamentId);
    const groups = groupByNormalizedEmail(recipients.map((r) => ({ ...r, preferredLocale: input.locale })));
    const url =
      input.mode === "DIRECT"
        ? `${getServerBaseUrl()}/league/my/teams/${encodeURIComponent(input.otherTeamId)}/matches/${encodeURIComponent(input.matchId)}`
        : divisionPairingsUrl(input.tournamentId, input.roundNumber);
    const key = input.mode === "DIRECT" ? "reported" : "toApprove";
    for (const g of groups) {
      const t = await getEmailTranslations(g.locale, "leagueMail");
      const match = `${input.homeName} – ${input.awayName}`;
      const html = mailHtml(
        t(`${key}Title`),
        [t(`${key}Body`, { match, score: input.score, division: input.divisionName, round: input.roundNumber }), t(`${key}Action`)],
        { href: url, label: t("awaitsButton") },
      );
      await sendEmail({ to: g.email, subject: t(`${key}Subject`, { match }), html });
    }
    return groups.length;
  } catch (err) {
    console.error("[league-mail] report mail failed for match", input.matchId, err);
    return 0;
  }
}

type ClubContact = { contactName: string | null; contactEmail: string | null } | null;

/** The club contact columns of a team: its club and, for a joint team (SVW WTO § 7), its second club. */
export const CLUB_CONTACTS_SELECT = {
  leagueClub: { select: { contactName: true, contactEmail: true } },
  secondLeagueClub: { select: { contactName: true, contactEmail: true } },
} as const;

/**
 * The contact addresses of a team's clubs (pure): the club's, then a joint
 * team's second club's (`Team.secondLeagueClubId`, SVW WTO § 7) — a
 * Spielgemeinschaft is run by both clubs, so both hear of its matches.
 */
export function teamClubContacts(team: { leagueClub: ClubContact; secondLeagueClub?: ClubContact }): { email: string; name: string }[] {
  return [team.leagueClub, team.secondLeagueClub ?? null].flatMap((c) =>
    c?.contactEmail ? [{ email: c.contactEmail, name: c.contactName ?? c.contactEmail }] : [],
  );
}

/**
 * Who hears that the next season exists (pure): every team's officials, plus
 * the contact of a joint team's second club (`teamClubContacts` without the
 * main club: its officials stand for it), each tagged with the team.
 */
export function nextSeasonRecipients(
  officials: readonly { teamId: string; email: string; name: string }[],
  teams: readonly { id: string; secondLeagueClub: ClubContact }[],
): { teamId: string; email: string; name: string }[] {
  return [
    ...officials,
    ...teams.flatMap((team) => teamClubContacts({ leagueClub: team.secondLeagueClub }).map((c) => ({ ...c, teamId: team.id }))),
  ];
}

/** Next-season mails per season and hour (a rollover runs once; a retry after a failure may mail again). */
export const NEXT_SEASON_MAILS_PER_SEASON_HOUR = 1;

/**
 * The next season exists (league WTO port, phase 6): the officials (every
 * role) of every team of the new season hear that their team was carried
 * over and that its participation must be confirmed again (SVW WTO § 6 (3):
 * the director grants the participation each season; the officials confirm
 * it on the team page), and the contact address of a joint team's second
 * club (SVW WTO § 7: the team's officials usually belong to its main club;
 * `nextSeasonRecipients`). One mail per normalized address naming its teams, in
 * the acting director's language; rate limited per season; after the commit,
 * never failing the rollover.
 */
export async function sendNextSeasonMails(input: { eventId: string; locale: string }): Promise<number> {
  try {
    const allowed = (await consumeRateLimit(`league-next-season:${input.eventId}`, NEXT_SEASON_MAILS_PER_SEASON_HOUR, 60 * 60 * 1000)).allowed;
    if (!allowed) return 0;
    const event = await db.event.findUnique({
      where: { id: input.eventId },
      select: {
        name: true,
        tournaments: {
          where: { isTestCopy: false },
          select: { name: true, teams: { select: { id: true, name: true, secondLeagueClub: CLUB_CONTACTS_SELECT.secondLeagueClub } } },
        },
      },
    });
    if (!event) return 0;
    const teams = event.tournaments.flatMap((t) => t.teams.map((team) => ({ ...team, division: t.name })));
    const recipients = nextSeasonRecipients(await loadTeamOfficialEmails(db, teams.map((t) => t.id)), teams);
    const byTeam = new Map(teams.map((t) => [t.id, t]));
    const groups = groupByNormalizedEmail(recipients.map((r) => ({ ...r, preferredLocale: input.locale })));
    for (const g of groups) {
      const own = [...new Set(g.players.map((r) => r.teamId))]
        .map((id) => byTeam.get(id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t));
      if (own.length === 0) continue;
      const t = await getEmailTranslations(g.locale, "leagueMail");
      const list = own.map((team) => `${team.name} (${team.division})`).join(", ");
      const html = mailHtml(
        t("nextSeasonTitle"),
        [t("nextSeasonBody", { season: event.name, teams: list }), t("nextSeasonAction")],
        { href: `${getServerBaseUrl()}/league/my`, label: t("nextSeasonButton") },
      );
      await sendEmail({ to: g.email, subject: t("nextSeasonSubject", { season: event.name }), html });
    }
    return groups.length;
  } catch (err) {
    console.error("[league-mail] next-season mail failed for season", input.eventId, err);
    return 0;
  }
}
