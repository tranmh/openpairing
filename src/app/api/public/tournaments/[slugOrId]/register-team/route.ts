import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { addressMayTry } from "@/lib/address-limit";
import { registrationContact } from "@/lib/registration/contact";
import { isSameEntrant } from "@/lib/registration/duplicates";
import { checkRequirements } from "@/lib/registration/fide-check";
import { hasOverlongText, requirementRefusal, stateRefusal } from "@/lib/registration/refusal";
import { requiredFields } from "@/lib/registration/requirements";
import { countEntrants, loadStageLock, registrationState } from "@/lib/registration/state";
import { lockTournamentRow } from "@/lib/rounds/lock";
import { checkInviteAccess } from "@/lib/invite-token";
import { teamRegistrationSchema } from "@/lib/validations/team-registration";
import { isTeamTournament } from "@/lib/tournament-types";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { registrationReceivedEmail } from "@/lib/email-templates";
import { normalizeLocale } from "@/lib/email/locale";
import { buildSingleEvent } from "@/lib/landing/ical";
import { getBaseUrl } from "@/lib/landing/base-url";
import { findOrCreatePlayerUser } from "@/lib/profile/user-resolver";
import { logAudit, portalActor } from "@/lib/audit";
import type { RegistrationIdentity } from "@/lib/profile/key";
import { route } from "@/lib/api/route";
import { notifyNewRegistration } from "@/lib/notify/new-registration";
import { withSchoolGrade } from "@/lib/registration/school-grade";

/**
 * Thrown inside the transaction when the submitted team name matches an
 * existing Team or a PENDING TeamRegistration of this tournament.
 */
class DuplicateTeamNameError extends Error {
  constructor(readonly teamName: string) {
    super("duplicateTeamName");
    this.name = "DuplicateTeamNameError";
  }
}

/**
 * Thrown when a roster player matches a Player already in the tournament, a
 * PENDING individual registration, a PENDING team registration's roster, or
 * an earlier player in the same submit. Same best-effort in-transaction
 * serialization trade-off as the individual register route.
 */
class DuplicatePlayerError extends Error {
  constructor(readonly playerName: string) {
    super("duplicateRegistration");
    this.name = "DuplicatePlayerError";
  }
}

const normalizeTeamName = (name: string) => name.trim().toLowerCase();

type StoredRoster = { name?: unknown; players?: unknown };

/** Raised inside the transaction: the last places are gone. */
class FullError extends Error {}
/** Raised inside the transaction: a further stage has begun. */
class StageStartedError extends Error {}

/** Roster identities from a stored teamData JSON blob (defensive reads). */
function rosterIdentities(teamData: unknown): RegistrationIdentity[] {
  const players = (teamData as StoredRoster | null)?.players;
  if (!Array.isArray(players)) return [];
  return players.filter(
    (p): p is RegistrationIdentity =>
      !!p && typeof p === "object" && typeof (p as { name?: unknown }).name === "string",
  );
}

/**
 * Captain self-registration of a whole team (SWISS_TEAM, RR_TEAM,
 * KNOCKOUT_TEAM). Gated by registrationOpen AND allowTeamRegistration plus
 * the same invite/deadline/consent gates as individual registration.
 * See docs/plans/team-captain-registration.md.
 */
type Params = { slugOrId: string };

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/register-team",
  {
    ns: "common",
    // The schema .parse() below answers 400 without details, as before.
    validation: { ns: "apiError", key: "invalidRegistrationData", details: false },
  },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");

    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 });
    }
    // Finished or started: no new teams, whatever the settings say.
    const settings = { ...tournament, registrationMaxPlayers: null, stageLock: await loadStageLock(db, tournament.id) };
    const state = registrationState(settings, 0);
    if (state === "finished" || state === "started" || state === "stage") return stateRefusal(state);

    if (!isTeamTournament(tournament.type)) {
      return NextResponse.json({ error: tApi("notTeamType") }, { status: 400 });
    }

    if (!tournament.registrationOpen || !tournament.allowTeamRegistration) {
      return NextResponse.json(
        { error: t("teamRegistrationNotOpen") },
        { status: 403 }
      );
    }

    const url = new URL(request.url);
    const inviteResult = checkInviteAccess(tournament, url.searchParams.get("invite"));
    if (!inviteResult.allowed) {
      return NextResponse.json({ error: inviteResult.reason }, { status: 403 });
    }

    if (state === "deadline") return stateRefusal(state);

    if (!(await addressMayTry(request, "registration"))) {
      return NextResponse.json({ error: t("tooManyRequests") }, { status: 429 });
    }

    // The account's address, or the one proven by the portal's sign-in link.
    const contact = await registrationContact(tournament.id);
    if (!contact) {
      return NextResponse.json({ error: t("magicLinkRequired") }, { status: 401 });
    }
    const email = contact.email;

    // Same Phase-B behavior as individual registration: a User row for the
    // captain; created Players link to it on approval (like a parent's bulk
    // submit — the relationship gate keeps auto-claim off).
    const registrantUserId = contact.kind === "account" ? contact.userId : (await findOrCreatePlayerUser(email)).id;

    // Malformed JSON → 400 instead of a 500 from the catch-all.
    const body = await request.json().catch(() => null);
    const submission = teamRegistrationSchema.parse(body);
    if (submission.players.some(hasOverlongText)) {
      return NextResponse.json({ error: t("invalidRegistrationData") }, { status: 400 });
    }

    // Server-side rules version gate
    if (
      tournament.rulesVersion &&
      submission.consents.acceptedRulesVersion !== tournament.rulesVersion
    ) {
      return NextResponse.json({ error: t("rulesMustBeAccepted") }, { status: 400 });
    }

    // Privacy gate
    if (submission.consents.acceptedPrivacyVersion !== tournament.privacyVersion) {
      return NextResponse.json({ error: t("privacyMustBeAccepted") }, { status: 400 });
    }

    const required = await checkRequirements(submission.players, requiredFields(tournament.registrationRequiredFields));
    if (!required.ok) return requirementRefusal(required.refusal);
    const adding = submission.players.length;
    if (registrationState(tournament, await countEntrants(db, tournament), new Date(), adding) === "full") return stateRefusal("full");

    // teamData envelope — players stay in board order (index 0 = board 1).
    // Registrant relationship is pinned to OTHER: a captain submits other
    // people, so approval must never auto-claim profiles onto the captain.
    const teamData = {
      name: submission.teamName.trim(),
      shortName: submission.teamShortName?.trim() || undefined,
      captainName: submission.captainName?.trim() || undefined,
      // The school grade is kept only for a school tournament (F-B1).
      players: submission.players.map((p) => withSchoolGrade(p, tournament.isSchoolTournament)),
      _registrant: {
        registrantName: submission.captainName?.trim() || submission.registrant?.registrantName,
        registrantRelationship: "OTHER",
        preferredLocale: submission.registrant?.preferredLocale,
      },
      _consents: submission.consents,
      _preferredLocale: normalizeLocale(submission.registrant?.preferredLocale),
      _userId: registrantUserId,
    };

    let created;
    try {
      created = await db.$transaction(async (tx) => {
        // Submits of one tournament take turns (the duplicate check holds).
        await lockTournamentRow(tx, tournament.id);
        if (await loadStageLock(tx, tournament.id)) throw new StageStartedError();
        // Counted again under the lock; and nobody overtakes the waiting list.
        const adding = submission.players.length;
        if (registrationState(tournament, await countEntrants(tx, tournament), new Date(), adding) === "full" || (tournament.registrationMaxPlayers != null && (await tx.registration.count({ where: { tournamentId: tournament.id, status: "WAITLISTED" } })) > 0)) throw new FullError();
        const [teams, pendingTeamRegs, pendingRegs, tournamentPlayers] =
          await Promise.all([
            tx.team.findMany({
              where: { tournamentId: tournament.id },
              select: { name: true },
            }),
            tx.teamRegistration.findMany({
              where: { tournamentId: tournament.id, status: "PENDING" },
              select: { teamData: true },
            }),
            tx.registration.findMany({
              where: { tournamentId: tournament.id, status: { in: ["PENDING", "WAITLISTED"] } },
              select: { playerData: true },
            }),
            tx.player.findMany({
              where: { tournamentId: tournament.id },
              select: {
                name: true,
                fideId: true,
                nationalId: true,
                pkz: true,
                dwzIndex: true,
                birthDate: true,
              },
            }),
          ]);

        const takenNames = new Set([
          ...teams.map((t) => normalizeTeamName(t.name)),
          ...pendingTeamRegs.map((r) =>
            normalizeTeamName(
              String((r.teamData as StoredRoster | null)?.name ?? "")
            )
          ),
        ]);
        if (takenNames.has(normalizeTeamName(teamData.name))) {
          throw new DuplicateTeamNameError(teamData.name);
        }

        const existing: RegistrationIdentity[] = [
          ...pendingRegs
            .map((r) => r.playerData as Partial<RegistrationIdentity> | null)
            .filter(
              (d): d is RegistrationIdentity =>
                !!d && typeof d.name === "string"
            ),
          ...pendingTeamRegs.flatMap((r) => rosterIdentities(r.teamData)),
          ...tournamentPlayers,
        ];
        for (const player of submission.players) {
          if (existing.some((e) => isSameEntrant(player, e))) {
            throw new DuplicatePlayerError(player.name);
          }
          existing.push(player); // catch duplicates within the same submit
        }

        const row = await tx.teamRegistration.create({
          data: {
            email,
            teamData: JSON.parse(JSON.stringify(teamData)),
            tournamentId: tournament.id,
          },
        });

        await logAudit(
          {
            tournamentId: tournament.id,
            actor: portalActor(email),
            type: "TEAM_REGISTRATION_CREATED",
            entity: { type: "teamRegistration", id: row.id },
            after: { status: "PENDING" },
            meta: { teamName: teamData.name, playerCount: submission.players.length },
          },
          tx,
        );

        return row;
      });
    } catch (err) {
      if (err instanceof FullError) return stateRefusal("full");
      if (err instanceof StageStartedError) return stateRefusal("stage");
      if (err instanceof DuplicateTeamNameError) {
        return NextResponse.json(
          { error: t("duplicateTeamName", { name: err.teamName }) },
          { status: 409 }
        );
      }
      if (err instanceof DuplicatePlayerError) {
        return NextResponse.json(
          { error: t("duplicateRegistration", { name: err.playerName }) },
          { status: 409 }
        );
      }
      throw err;
    }

    // The owner hears of it; a failed mail never fails the registration.
    void notifyNewRegistration({
      tournamentId: tournament.id,
      team: teamData.name,
      players: submission.players.map((p, i) => ({ name: p.name, club: p.club, fideCheck: required.fide[i] })),
      at: created.createdAt,
    });

    const { value: icsValue } = buildSingleEvent(
      {
        id: tournament.id,
        name: tournament.name,
        publicSlug: tournament.publicSlug,
        dateFrom: tournament.dateFrom,
        dateTo: tournament.dateTo,
        location: tournament.location,
      },
      getBaseUrl(request)
    );

    await sendEmail({
      to: email,
      subject: `${(await getTranslations("email"))("registrationReceivedSubject")} - ${tournament.name}`,
      html: await registrationReceivedEmail(
        tournament.name,
        `${teamData.name} (${submission.players.map((p) => p.name).join(", ")})`
      ),
      attachments: icsValue
        ? [
            {
              filename: `${tournament.publicSlug || tournament.id}.ics`,
              content: icsValue,
              contentType: "text/calendar; charset=utf-8",
            },
          ]
        : undefined,
    });

    return NextResponse.json(
      { id: created.id, status: created.status, teamName: teamData.name },
      { status: 201 }
    );
  },
);

/**
 * The captain's own team submissions for this tournament (by portal email) —
 * feeds the status list on the public register page.
 */
export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/register-team",
  { ns: "common" },
  async (_request, { slugOrId }) => {
    const t = await getTranslations("apiError");

    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 });
    }

    const contact = await registrationContact(tournament.id);
    if (!contact) {
      return NextResponse.json({ error: t("magicLinkRequired") }, { status: 401 });
    }

    const rows = await db.teamRegistration.findMany({
      where: {
        tournamentId: tournament.id,
        // An account sees what it sent itself, not what else runs under its address.
        ...(contact.kind === "account" ? { teamData: { path: ["_userId"], equals: contact.userId } } : { email: contact.email }),
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({
      teamRegistrations: rows.map((r) => {
        const data = r.teamData as StoredRoster | null;
        const players = Array.isArray(data?.players) ? data.players : [];
        return {
          id: r.id,
          status: r.status,
          rejectionNote: r.rejectionNote,
          createdAt: r.createdAt.toISOString(),
          teamName: typeof data?.name === "string" ? data.name : "",
          players: players
            .map((p) => (p as { name?: unknown }).name)
            .filter((n): n is string => typeof n === "string"),
        };
      }),
    });
  },
);
