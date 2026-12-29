/**
 * The mails of a postponement (league WTO port, phase 7; a product decision,
 * not a WTO rule — SVW WTO § 14 (4) only says a move "soll … bekannt gegeben
 * sein"):
 * - requested → the other team's officials (every role; a director's request
 *   names no side: both teams') and the division's directors;
 * - consented / declined → who asked (the requesting user) and the directors;
 * - approved / refused by the director, or a direct postpone → both teams'
 *   officials and both clubs' contact addresses (a joint team's second club
 *   too, `teamClubContacts`).
 * One mail per normalized address (`groupByNormalizedEmail`), in the acting
 * user's language (users keep no language of their own; the other league
 * mails do the same); `POSTPONEMENT_MAILS_PER_MATCH_HOUR` per match.
 * Fire-and-forget after the commit: a mail failure never fails the request.
 */
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/email-templates";
import { getEmailTranslations } from "@/lib/email/locale";
import { groupByNormalizedEmail } from "@/lib/notify/recipient-groups";
import { db } from "@/lib/db";
import { consumeRateLimit } from "@/lib/rate-limit";
import { CLUB_CONTACTS_SELECT, loadDivisionDirectorEmails, teamClubContacts } from "./league-mail";
import { loadTeamOfficialEmails } from "./officials";
import { leagueDay } from "./league-time";

/** Postponement mails per match and hour (a request, the answer and the decision fit; a loop does not). */
export const POSTPONEMENT_MAILS_PER_MATCH_HOUR = 6;

export type PostponementMailEvent = "requested" | "consented" | "declined" | "approved" | "refused" | "moved";

type Recipient = { email: string; name: string };

const BASE_STYLE = "font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1a1a1a;";

/** Who hears of an event (pure: the caller loads the candidates). */
export function postponementMailRecipients(
  event: PostponementMailEvent,
  c: {
    homeOfficials: readonly Recipient[];
    awayOfficials: readonly Recipient[];
    directors: readonly Recipient[];
    clubContacts: readonly Recipient[];
    /** The asking side of a request (null: the director asked). */
    requestingSide: "HOME" | "AWAY" | null;
    /** The user who asked. */
    requester: Recipient | null;
  },
): Recipient[] {
  const side = (s: "HOME" | "AWAY") => (s === "HOME" ? c.homeOfficials : c.awayOfficials);
  switch (event) {
    case "requested":
      return [...(c.requestingSide === null ? [...c.homeOfficials, ...c.awayOfficials] : side(c.requestingSide === "HOME" ? "AWAY" : "HOME")), ...c.directors];
    case "consented":
    case "declined":
      return [...(c.requester ? [c.requester] : []), ...c.directors];
    case "approved":
    case "refused":
    case "moved":
      return [...c.homeOfficials, ...c.awayOfficials, ...c.clubContacts];
  }
}

/**
 * Send the mails of one postponement event of `matchId`. `from` / `to`: the
 * match's date before and the date asked for (or set). Returns the number of
 * mails sent (0 when rate limited or nothing to tell).
 */
export async function sendPostponementMails(input: {
  tournamentId: string;
  matchId: string;
  event: PostponementMailEvent;
  requestId: string | null;
  from: Date | null;
  to: Date;
  locale: string;
}): Promise<number> {
  try {
    const allowed = (await consumeRateLimit(`league-postponement:${input.matchId}`, POSTPONEMENT_MAILS_PER_MATCH_HOUR, 60 * 60 * 1000)).allowed;
    if (!allowed) return 0;
    const match = await db.teamPairing.findFirst({
      where: { id: input.matchId, round: { tournamentId: input.tournamentId } },
      select: {
        homeTeamId: true,
        awayTeamId: true,
        round: { select: { roundNumber: true, tournament: { select: { name: true } } } },
        homeTeam: { select: { name: true, ...CLUB_CONTACTS_SELECT } },
        awayTeam: { select: { name: true, ...CLUB_CONTACTS_SELECT } },
      },
    });
    if (!match || !match.awayTeamId || !match.awayTeam) return 0;
    const request = input.requestId
      ? await db.postponementRequest.findUnique({
          where: { id: input.requestId },
          select: { requestedByTeamId: true, requestedBy: { select: { email: true, name: true } } },
        })
      : null;
    const officials = await loadTeamOfficialEmails(db, [match.homeTeamId, match.awayTeamId]);
    const needsDirectors = input.event === "requested" || input.event === "consented" || input.event === "declined";
    const directors = needsDirectors ? await loadDivisionDirectorEmails(input.tournamentId) : [];
    const requestingSide = request?.requestedByTeamId
      ? request.requestedByTeamId === match.homeTeamId
        ? "HOME"
        : request.requestedByTeamId === match.awayTeamId
          ? "AWAY"
          : null
      : null;
    const recipients = postponementMailRecipients(input.event, {
      homeOfficials: officials.filter((o) => o.teamId === match.homeTeamId),
      awayOfficials: officials.filter((o) => o.teamId === match.awayTeamId),
      directors,
      clubContacts: [...teamClubContacts(match.homeTeam), ...teamClubContacts(match.awayTeam)],
      requestingSide,
      requester: request?.requestedBy ?? null,
    }).filter((r) => typeof r.email === "string" && r.email !== "");
    const groups = groupByNormalizedEmail(recipients.map((r) => ({ ...r, preferredLocale: input.locale })));
    const params = {
      match: `${match.homeTeam.name} – ${match.awayTeam.name}`,
      division: match.round.tournament.name,
      round: match.round.roundNumber,
      from: input.from ? leagueDay(input.from) : "–",
      to: leagueDay(input.to),
    };
    const key = `postponement.${input.event}`;
    for (const g of groups) {
      const t = await getEmailTranslations(g.locale, "leagueMail");
      const html = `<div style="${BASE_STYLE}"><h2>${escapeHtml(t(`${key}.title`))}</h2><p>${escapeHtml(t(`${key}.body`, params))}</p></div>`;
      await sendEmail({ to: g.email, subject: t(`${key}.subject`, params), html });
    }
    return groups.length;
  } catch (err) {
    console.error("[league-mail] postponement mail failed for match", input.matchId, err);
    return 0;
  }
}
