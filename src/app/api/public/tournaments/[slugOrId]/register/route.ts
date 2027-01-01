import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { addressMayTry, mailboxMayTry } from "@/lib/address-limit";
import { checkInviteAccess } from "@/lib/invite-token";
import {
  registrationFormSchema,
  bulkRegistrationSchema,
} from "@/lib/validations/registration";
import { contactEmail } from "@/lib/validations/email";
import { normalizeEmail } from "@/lib/email/address";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { registrationReceivedEmail } from "@/lib/email-templates";
import { normalizeLocale } from "@/lib/email/locale";
import { buildSingleEvent } from "@/lib/landing/ical";
import { getBaseUrl } from "@/lib/landing/base-url";
import { recognizeReturningPlayer } from "@/lib/profile/load-profile-data";
import { findOrCreatePlayerUser } from "@/lib/profile/user-resolver";
import { route } from "@/lib/api/route";
import { notifyNewRegistration } from "@/lib/notify/new-registration";
import { withSchoolGrade } from "@/lib/registration/school-grade";
import { registrationContact } from "@/lib/registration/contact";
import { DuplicateRegistrationError, isSameEntrant, loadEntrantIdentities } from "@/lib/registration/duplicates";
import { checkRequirements } from "@/lib/registration/fide-check";
import { hasOverlongText, requirementRefusal, stateRefusal } from "@/lib/registration/refusal";
import { requiredFields } from "@/lib/registration/requirements";
import { countEntrants, loadStageLock, registrationState } from "@/lib/registration/state";
import { generateToken, hashToken } from "@/lib/magic-link";
import { lockTournamentRow } from "@/lib/rounds/lock";
import { feeSettings, quoteFee } from "@/lib/fees/tiers";
import { loadWaiting, nextWaitlistPosition, noteWaitlist } from "@/lib/registration/waitlist";

/** Open registrations one address may hold in a tournament: an account registers a whole club, an unproven address a family. */
const MAX_OPEN = { account: 100, other: 20 } as const;

/** Raised inside the transaction: the address holds too many open registrations. */
class TooManyRegistrationsError extends Error {}
/** Raised inside the transaction: the last place went to somebody else, or the tournament started. */
class NotOpenError extends Error {
  constructor(readonly state: Exclude<ReturnType<typeof registrationState>, "open">) {
    super(state);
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
    // Finished, started, closed or past the deadline; a full field is checked
    // with the number of players below.
    const state = registrationState({ ...tournament, registrationMaxPlayers: null, stageLock: await loadStageLock(db, tournament.id) }, 0);
    if (state !== "open") return stateRefusal(state);

    const url = new URL(request.url);
    const inviteResult = checkInviteAccess(tournament, url.searchParams.get("invite"));
    if (!inviteResult.allowed) {
      return NextResponse.json({ error: inviteResult.reason }, { status: 403 });
    }

    if (!(await addressMayTry(request, "registration"))) {
      return NextResponse.json({ error: t("tooManyRequests") }, { status: 429 });
    }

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
    // The form's trap field: invisible to people, filled in by programs.
    if ((body as { website?: unknown }).website || parsed.players.some(hasOverlongText)) {
      return NextResponse.json({ error: t("invalidRegistrationData") }, { status: 400 });
    }

    // Whose address: the account's or the proven portal address, never asked
    // for again; otherwise the one typed in, which is required.
    const contact = await registrationContact(tournament.id);
    const typed = contact ? null : contactEmail("").safeParse((body as { email?: unknown }).email);
    if (typed && !typed.success) {
      return NextResponse.json({ error: t("registrationEmailRequired"), code: "EMAIL_REQUIRED" }, { status: 400 });
    }
    const email = contact?.email ?? normalizeEmail(typed!.data!);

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

    const required = await checkRequirements(playersData.players, requiredFields(tournament.registrationRequiredFields));
    if (!required.ok) return requirementRefusal(required.refusal);

    // A typed address gets a mail nobody there may have asked for: few of them.
    if (!contact && !(await mailboxMayTry("registration", email))) {
      return NextResponse.json({ error: t("tooManyRequests") }, { status: 429 });
    }

    // The account the approved player is linked to. An address proven by the
    // sign-in link makes one on first use; an unproven address never does.
    const linkedUserId = contact?.kind === "account" ? contact.userId : contact ? (await findOrCreatePlayerUser(email)).id : undefined;
    // An account's first own entry is the account holder; everybody after it,
    // and everybody entered through "register another player" or as somebody's
    // child or pupil, is not.
    const forOther =
      contact?.kind === "account" &&
      !isBulk &&
      ((body as { forOther?: unknown }).forOther === true ||
        (playersData.players[0].registrantRelationship ?? "SELF") !== "SELF" ||
        (await db.registration.count({ where: { tournamentId: tournament.id, registeredByUserId: contact.userId, status: { in: ["PENDING", "APPROVED", "WAITLISTED"] } } })) > 0);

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
        : contact?.kind === "account"
          ? {
              registrantName: contact.name,
              registrantRelationship: !forOther ? ("SELF" as const) : player.registrantRelationship && player.registrantRelationship !== "SELF" ? player.registrantRelationship : ("OTHER" as const),
              preferredLocale: player.preferredLocale,
            }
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
        _userId: linkedUserId,
        // Nobody has proven the typed address: the approval links no account by it.
        ...(contact ? {} : { _addressUnverified: true }),
      };
      // Without an account the confirmation mail carries the way to change it.
      const token = contact?.kind === "account" ? null : generateToken();
      return { player, enrichedPlayerData, token };
    });

    // All-or-nothing create with an in-transaction duplicate guard.
    //
    // Identity key (see isSameRegistrationIdentity; the name in any order): fideId > nationalId >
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
    // Full: only whoever says so goes on the waiting list.
    const joinWaitlist = (body as { joinWaitlist?: unknown }).joinWaitlist === true;
    let created;
    try {
      created = await db.$transaction(async (tx) => {
        // Submits of one tournament take turns: the duplicate check and the
        // number of places hold.
        await lockTournamentRow(tx, tournament.id);
        const current = await tx.tournament.findUnique({ where: { id: tournament.id } });
        const at = new Date();
        const entrants = current ? await countEntrants(tx, current) : 0;
        const waiting = (await loadWaiting(tx, tournament.id)).length;
        let now = current ? registrationState({ ...current, stageLock: await loadStageLock(tx, current.id) }, entrants, at, enriched.length) : "closed";
        // Nobody overtakes the waiting list: whoever waits comes first.
        if (now === "open" && waiting > 0 && current!.registrationMaxPlayers != null) now = "full";
        if (now !== "open" && !(now === "full" && joinWaitlist)) throw new NotOpenError(now);
        let free = now === "open" ? Infinity : waiting > 0 ? 0 : current!.registrationMaxPlayers! - entrants;
        let position = await nextWaitlistPosition(tx, tournament.id);
        const fees = feeSettings(current!);
        const held = await tx.registration.count({ where: { tournamentId: tournament.id, email, status: { in: ["PENDING", "WAITLISTED"] } } });
        if (held + enriched.length > (contact?.kind === "account" ? MAX_OPEN.account : MAX_OPEN.other)) throw new TooManyRegistrationsError();
        const existing = await loadEntrantIdentities(tx, tournament.id);

        const rows = [];
        for (const [i, { player, enrichedPlayerData, token }] of enriched.entries()) {
          if (existing.some((e) => isSameEntrant(player, e))) {
            throw new DuplicateRegistrationError(player.name);
          }
          existing.push(player); // catch duplicates within the same submit
          const placed = free-- > 0;
          const fee = quoteFee(fees, player, at);
          const row = await tx.registration.create({
              data: {
                createdAt: at,
                ...(placed ? {} : { status: "WAITLISTED", waitlistPosition: position++ }),
                ...(fee ? { feeAmount: fee.amount, feeTier: fee.reason } : {}),
                email,
                playerData: JSON.parse(JSON.stringify(enrichedPlayerData)),
                tournamentId: tournament.id,
                fideCheck: required.fide[i],
                registeredByUserId: contact?.kind === "account" ? contact.userId : null,
                manageTokenHash: token ? hashToken(token) : null,
              },
              omit: { manageTokenHash: true, promotionTokenHash: true },
            });
          if (!placed) await noteWaitlist(tx, tournament.id, row, "JOINED");
          rows.push(row);
        }
        return rows;
      });
    } catch (err) {
      if (err instanceof NotOpenError) return stateRefusal(err.state);
      if (err instanceof TooManyRegistrationsError) {
        return NextResponse.json({ error: t("tooManyOpenRegistrations") }, { status: 429 });
      }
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
      players: playersData.players.map((p, i) => ({ name: p.name, club: p.club, fideCheck: required.fide[i] })),
      at: created[0]?.createdAt ?? new Date(),
    });

    // Each waiting entry's place in the queue.
    const queue = created.some((r) => r.status === "WAITLISTED") ? (await loadWaiting(db, tournament.id)).map((r) => r.id) : [];
    const waiting = created.flatMap((r, i) => (r.status === "WAITLISTED" ? [{ name: enriched[i].player.name, place: queue.indexOf(r.id) + 1 }] : [])).filter((w) => w.place > 0);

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
        playersData.players.map((p) => p.name).join(", "),
        enriched.map(({ player, token }) => ({
          name: player.name,
          url: `${getServerBaseUrl()}/public/tournaments/${encodeURIComponent(tournament.publicSlug || tournament.id)}${token ? `/register/manage?token=${token}` : ""}`,
        })),
        waiting,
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
    // Never for a typed address: the answer would tell a stranger about its owner.
    try {
      if (contact) returningHints = await recognizeReturningPlayer(email);
    } catch (err) {
      console.error("[register] recognizeReturningPlayer failed:", err);
    }

    const responseBody = isBulk
      ? { registrations: created, returning: returningHints }
      : { ...created[0], ...(waiting[0] ? { waitlistPlace: waiting[0].place } : {}), returning: returningHints };

    return NextResponse.json(responseBody, { status: 201 });
  },
);
