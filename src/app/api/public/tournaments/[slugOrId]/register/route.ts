import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { getPortalEmail } from "@/lib/portal-auth";
import { checkInviteAccess } from "@/lib/invite-token";
import {
  registrationFormSchema,
  bulkRegistrationSchema,
} from "@/lib/validations/registration";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { registrationReceivedEmail } from "@/lib/email-templates";
import { normalizeLocale } from "@/lib/email/locale";
import { buildSingleEvent } from "@/lib/landing/ical";
import { getBaseUrl } from "@/lib/landing/base-url";
import { recognizeReturningPlayer } from "@/lib/profile/load-profile-data";
import { findOrCreatePlayerUser } from "@/lib/profile/user-resolver";
import {
  isSameRegistrationIdentity,
  type RegistrationIdentity,
} from "@/lib/profile/key";
import { route } from "@/lib/api/route";
import { notifyNewRegistration } from "@/lib/notify/new-registration";
import { withSchoolGrade } from "@/lib/registration/school-grade";

/**
 * Thrown inside the registration transaction when a submitted player matches
 * an existing PENDING registration, a Player already in the tournament, or
 * another player in the same submit. Registration has no unique constraint
 * (playerData is JSON), so this in-transaction re-check is best-effort
 * serialization: it shrinks the race window from "entire request" to the
 * transaction body — the same trade-off the result-submission routes make.
 */
class DuplicateRegistrationError extends Error {
  constructor(readonly playerName: string) {
    super("duplicateRegistration");
    this.name = "DuplicateRegistrationError";
  }
}

type Params = { slugOrId: string };

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/register",
  {
    ns: "common",
    // The schema .parse() calls below answer 400 without details, as before.
    validation: { ns: "apiError", key: "invalidRegistrationData", details: false },
  },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");

    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 });
    }
    // An arbiter may leave registration open after the end; a finished
    // tournament takes no new entrants.
    if (tournament.status === "COMPLETED") {
      return NextResponse.json({ error: t("tournamentFinishedNoRegistration") }, { status: 409 });
    }

    if (!tournament.registrationOpen) {
      return NextResponse.json(
        { error: t("registrationNotOpen") },
        { status: 403 }
      );
    }

    const url = new URL(request.url);
    const inviteResult = checkInviteAccess(tournament, url.searchParams.get("invite"));
    if (!inviteResult.allowed) {
      return NextResponse.json({ error: inviteResult.reason }, { status: 403 });
    }

    if (
      tournament.registrationDeadline &&
      new Date() > tournament.registrationDeadline
    ) {
      return NextResponse.json({ error: t("registrationDeadlinePassed") }, { status: 403 });
    }

    const email = await getPortalEmail(tournament.id);
    if (!email) {
      return NextResponse.json({ error: t("magicLinkRequired") }, { status: 401 });
    }

    // Phase B: ensure a User row exists for this email. Auto-creates a
    // PLAYER User on first registration; finds it on subsequent ones.
    // Player.userId is set on Player creation in the approval route — see
    // src/app/api/tournaments/[id]/registrations/[registrationId]/route.ts.
    const registrantUser = await findOrCreatePlayerUser(email);

    // Malformed JSON is client-sendable — coalesce to null so the schema
    // parse below answers 400 invalidRegistrationData instead of the
    // SyntaxError becoming a 500 in the catch-all (BUG-019).
    const body = await request.json().catch(() => null);

    // Accept either single-player (legacy) or bulk shape. The typeof guard
    // also keeps the `in` probe from throwing on the JSON document `null`.
    const isBulk =
      !!body && typeof body === "object" && "players" in body && Array.isArray(body.players);
    const parsed = isBulk
      ? bulkRegistrationSchema.parse(body)
      : { players: [registrationFormSchema.parse(body)], registrant: undefined, consents: undefined };
    // The school grade is kept only for a school tournament (F-B1).
    const playersData = {
      ...parsed,
      players: parsed.players.map((p) => withSchoolGrade(p, tournament.isSchoolTournament)),
    };

    // Server-side rules version gate
    if (tournament.rulesVersion) {
      const accepted = isBulk
        ? playersData.consents?.acceptedRulesVersion
        : playersData.players[0]?.acceptedRulesVersion;
      if (accepted !== tournament.rulesVersion) {
        return NextResponse.json(
          { error: t("rulesMustBeAccepted") },
          { status: 400 }
        );
      }
    }

    // Privacy gate
    const privacyAccepted = isBulk
      ? playersData.consents?.acceptedPrivacyVersion
      : playersData.players[0]?.acceptedPrivacyVersion;
    if (privacyAccepted !== tournament.privacyVersion) {
      return NextResponse.json(
        { error: t("privacyMustBeAccepted") },
        { status: 400 }
      );
    }

    // Build the enriched payloads first (pure), then create ALL rows in one
    // transaction below — a partial failure must not leave a half-committed
    // bulk submit behind.
    const enriched = playersData.players.map((player) => {
      // Embed registrant + consents into playerData for later approval to extract.
      //
      // For the single-player (legacy) shape, registrationFormSchema accepts
      // `registrantName` / `registrantRelationship` / `preferredLocale` at
      // the player level. Synthesise a registrant block from those so the
      // approval route can apply the SAME relationship-gated auto-claim
      // policy as the bulk shape — otherwise PARENT/COACH/OTHER on the
      // single-player path silently auto-claim, which is the exact UX bug
      // the relationship enum exists to prevent (preserve kid autonomy).
      const inferredRegistrant = isBulk
        ? playersData.registrant
        : player.registrantRelationship
          ? {
              registrantName: player.registrantName,
              registrantRelationship: player.registrantRelationship,
              preferredLocale: player.preferredLocale,
            }
          : undefined;
      const enrichedPlayerData = {
        ...player,
        _registrant: inferredRegistrant,
        _consents: isBulk
          ? playersData.consents
          : {
              acceptedRulesVersion: player.acceptedRulesVersion,
              acceptedPrivacyVersion: player.acceptedPrivacyVersion,
              photoConsent: player.photoConsent ?? false,
              profileConsent: player.profileConsent ?? false,
            },
        _preferredLocale: normalizeLocale(
          isBulk ? playersData.registrant?.preferredLocale : player.preferredLocale
        ),
        // Phase B: pass the registrant's User id so the approval route can set
        // Player.userId on the new Player row.
        _userId: registrantUser.id,
      };
      return { player, enrichedPlayerData };
    });

    // All-or-nothing create with an in-transaction duplicate guard.
    //
    // Identity key (see isSameRegistrationIdentity): fideId > nationalId >
    // pkz+dwzIndex > normalized name (+ birth year when both sides know it).
    // Deliberately NOT email — a parent registers several kids from one
    // mailbox. A submitted player is a duplicate when it matches
    //   (a) a PENDING registration of this tournament (double-click/retry;
    //       REJECTED ones don't block so a rejected player may re-register,
    //       and APPROVED ones are covered by (b) via their Player row),
    //   (b) a Player already in the tournament (covers approved
    //       registrations AND withdrawn players — re-activating a withdrawn
    //       player is the arbiter's job, not a second registration), or
    //   (c) an earlier player in the same bulk submit.
    let created;
    try {
      created = await db.$transaction(async (tx) => {
        const [pendingRegs, tournamentPlayers] = await Promise.all([
          tx.registration.findMany({
            where: { tournamentId: tournament.id, status: "PENDING" },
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
        const existing: RegistrationIdentity[] = [
          ...pendingRegs
            .map((r) => r.playerData as Partial<RegistrationIdentity> | null)
            .filter(
              (d): d is RegistrationIdentity =>
                !!d && typeof d.name === "string"
            ),
          ...tournamentPlayers,
        ];

        const rows = [];
        for (const { player, enrichedPlayerData } of enriched) {
          if (existing.some((e) => isSameRegistrationIdentity(player, e))) {
            throw new DuplicateRegistrationError(player.name);
          }
          existing.push(player); // catch duplicates within the same submit
          rows.push(
            await tx.registration.create({
              data: {
                email,
                playerData: JSON.parse(JSON.stringify(enrichedPlayerData)),
                tournamentId: tournament.id,
              },
            })
          );
        }
        return rows;
      });
    } catch (err) {
      if (err instanceof DuplicateRegistrationError) {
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
      players: playersData.players.map((p) => ({ name: p.name, club: p.club })),
      at: created[0]?.createdAt ?? new Date(),
    });

    // Build .ics attachment from tournament dates so the registrant gets
    // a calendar invite alongside the confirmation.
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
        playersData.players.map((p) => p.name).join(", ")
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

    // Phase A: surface returning-player hints so the form can show a
    // welcome-back banner. Best-effort — never blocks registration on failure.
    let returningHints: Awaited<ReturnType<typeof recognizeReturningPlayer>> | null = null;
    try {
      returningHints = await recognizeReturningPlayer(email);
    } catch (err) {
      console.error("[register] recognizeReturningPlayer failed:", err);
    }

    const responseBody = isBulk
      ? { registrations: created, returning: returningHints }
      : { ...created[0], returning: returningHints };

    return NextResponse.json(responseBody, { status: 201 });
  },
);
