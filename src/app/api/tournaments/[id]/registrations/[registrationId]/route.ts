import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { playerRegistrationApprovalSchema } from "@/lib/validations/registration";
import { sendEmail } from "@/lib/email";
import {
  registrationApprovedEmail,
  registrationRejectedEmail,
} from "@/lib/email-templates";
import { logAudit, userActor } from "@/lib/audit";
import { authed, parseBody, route } from "@/lib/api/route";
import { lateEntryConflictResponse, noticePayload, requireLateEntryOk } from "@/lib/api/late-entry";
import { createAutoBackup } from "@/lib/backup";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";
import { revokeFideMode } from "@/lib/fide-mode";
import { insertLateEntryByes, lockMissedRounds, type MissedRoundChange } from "@/lib/late-entry/apply";
import { fillFreedPlaces, noteWaitlist } from "@/lib/registration/waitlist";
import { nextStartingRank } from "@/lib/starting-rank";
import { decideLateEntry } from "@/lib/late-entry/check";
import { loadLateEntryContext } from "@/lib/late-entry/context";
import {
  InvalidRegistrationDataError,
  parseRegistrationPlayerData,
  readRegistrationEnvelope,
  resolveUserIdForRegistration,
  buildApprovedPlayerData,
  autoClaimProfileForApproval,
} from "@/lib/registration/approve-player";

type Params = { id: string; registrationId: string };

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/registrations/[registrationId]",
  { ns: "common", validation: { ns: "apiError", key: "invalidData" }, onError: lateEntryConflictResponse },
  async (request, { id, registrationId }) => {
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    const body = await parseBody(request, playerRegistrationApprovalSchema, {
      ns: "apiError",
      key: "invalidData",
    });
    const { status, rejectionNote, missedRounds = [] } = body;

    const registration = await db.registration.findUnique({
      where: { id: registrationId },
    });

    if (!registration || registration.tournamentId !== id) {
      return NextResponse.json(
        { error: tApi("registrationNotFound") },
        { status: 404 }
      );
    }

    // An entry on the waiting list may be refused; its place comes from the list only.
    if (registration.status !== "PENDING" && !(registration.status === "WAITLISTED" && status === "REJECTED")) {
      return NextResponse.json(
        { error: tApi("registrationAlreadyProcessed") },
        { status: 409 }
      );
    }

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { id: true, name: true, publicSlug: true, defaultFeeStatus: true, isTestCopy: true },
    });

    if (!tournament) {
      return NextResponse.json(
        { error: tE("tournamentNotFound") },
        { status: 404 }
      );
    }

    if (status === "APPROVED") {
      let playerData;
      try {
        playerData = parseRegistrationPlayerData(registrationId, registration.playerData);
      } catch (err) {
        if (err instanceof InvalidRegistrationDataError) {
          return NextResponse.json(
            { error: tApi("registrationDataInvalid") },
            { status: 400 }
          );
        }
        throw err;
      }

      // Late entry: snapshot atStart at insert when R1 has already fired.
      // PENDING rounds are placeholders from import / restore — exclude.
      // See docs/plans/freeze-rating-at-tournament-start.md.
      const roundsExist = await db.round.count({ where: { tournamentId: id, status: { not: "PENDING" } } });

      // Pull journey-bundle fields out of the JSON envelope (added by the
      // public registration endpoint; stored alongside the player schema).
      const envelope = readRegistrationEnvelope(registration.playerData);
      const registrant = envelope.registrant;
      // Phase B: registrant User id (set by the public registration endpoint).
      // Falls back to email-based User lookup for legacy Registration rows.
      const userIdForPlayer = await resolveUserIdForRegistration(
        db,
        envelope.userId,
        registration.email,
        envelope.addressUnverified,
      );

      // Late entry (docs/plans/arbiter-flexibility.md, Phase 4): the missed
      // rounds as bye rows, the FIDE-mode rule, the not-paired notice.
      const lateEntry = roundsExist > 0 ? await loadLateEntryContext(id, "player") : null;
      const decision = await requireLateEntryOk(
        lateEntry
          ? decideLateEntry({ ctx: lateEntry, missedRounds, acks: parseAcknowledgements({ searchParams: ackSearchParams(request), body }) })
          : missedRounds.length > 0
            ? { kind: "invalid", violation: { key: "missedRoundsNotApplicable", params: {} } }
            : { kind: "ok", fideRevoke: false, notice: null },
        id,
      );
      if (decision.fideRevoke) await createAutoBackup(id, "BLOCK_OVERRIDE");

      // Create player from validated registration data; the starting rank
      // is read under the Tournament row (`nextStartingRank`, FINDING-11).
      const data = (startingRank: number) =>
        buildApprovedPlayerData(playerData, envelope, userIdForPlayer, {
          tournamentId: id,
          defaultFeeStatus: tournament.defaultFeeStatus,
          startingRank,
          roundsExist: roundsExist > 0,
          email: registration.email,
          fee: registration,
        });
      let changes: MissedRoundChange[] = [];
      const player =
        missedRounds.length > 0 || decision.fideRevoke
          ? await db.$transaction(async (tx) => {
              // The missed rounds first (global lock order: Round rows before the new
              // entrant's row, which holds the Tournament row's key share).
              await lockMissedRounds(tx, id, missedRounds.map((m) => m.roundNumber));
              const created = await tx.player.create({ data: data(await nextStartingRank(tx, id)) });
              // Rounds locked inside the writer; the Tournament row (revoke) last.
              changes = await insertLateEntryByes(tx, { tournamentId: id, playerId: created.id, missedRounds });
              if (decision.fideRevoke) {
                await logAudit(
                  {
                    tournamentId: id,
                    actor: userActor(authResult.session),
                    type: "BLOCK_OVERRIDDEN",
                    entity: { type: "player", id: created.id },
                    meta: { block: "LATE_ENTRY_FIDE_BYE", action: "approveRegistration" },
                  },
                  tx,
                );
                await revokeFideMode(tx, id, userActor(authResult.session), "LATE_ENTRY_BYE");
              }
              return created;
            })
          : await db.$transaction(async (tx) => tx.player.create({ data: data(await nextStartingRank(tx, id)) }));

      await db.registration.update({
        where: { id: registrationId },
        data: { status: "APPROVED", playerId: player.id },
      });

      await logAudit({
        tournamentId: id,
        actor: userActor(authResult.session),
        type: "REGISTRATION_APPROVED",
        entity: { type: "registration", id: registrationId },
        before: { status: "PENDING" },
        after: { status: "APPROVED", playerId: player.id },
        meta: { playerName: playerData.name, ...(changes.length > 0 ? { lateEntry: true, missedRounds: changes } : {}) },
      });

      // Phase B §B4: auto-claim PlayerProfile if the registrant relationship
      // is SELF (or absent — treat as SELF). For PARENT/COACH/OTHER, skip:
      // the parent claims manually via /account/profile to preserve kid
      // autonomy. Best-effort — failures don't roll back approval.
      await autoClaimProfileForApproval(userIdForPlayer, registrant, {
        fideId: player.fideId,
        pkz: player.pkz,
        dwzIndex: player.dwzIndex,
        nationalId: player.nationalId,
        email: player.email,
      });

      const baseUrl = getServerBaseUrl();
      const slug = tournament.publicSlug || tournament.id;
      const portalUrl = `${baseUrl}/public/tournaments/${slug}/portal`;

      // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) never mails.
      if (!tournament.isTestCopy) await sendEmail({
        to: registration.email,
        subject: `${(await getTranslations("email"))("registrationApprovedSubject")} - ${tournament.name}`,
        html: await registrationApprovedEmail(
          tournament.name,
          playerData.name,
          portalUrl
        ),
      });

      const notice = await noticePayload(decision.notice, id);
      return NextResponse.json({
        status: "APPROVED",
        playerId: player.id,
        ...(lateEntry ? { missedRounds: changes, notice } : {}),
      });
    } else {
      await db.registration.update({
        where: { id: registrationId },
        data: { status: "REJECTED", rejectionNote, waitlistPosition: null },
      });
      if (registration.status === "WAITLISTED") await noteWaitlist(db, id, registration, "LEFT", authResult.session.user.name ?? "");
      else await fillFreedPlaces(id);

      await logAudit({
        tournamentId: id,
        actor: userActor(authResult.session),
        type: "REGISTRATION_REJECTED",
        entity: { type: "registration", id: registrationId },
        before: { status: registration.status },
        after: { status: "REJECTED" },
        meta: { rejectionNote: rejectionNote?.slice(0, 200) },
      });

      const playerData = registration.playerData as Record<string, unknown>;
      // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) never mails.
      if (!tournament.isTestCopy) await sendEmail({
        to: registration.email,
        subject: `${(await getTranslations("email"))("registrationRejectedSubject")} - ${tournament.name}`,
        html: await registrationRejectedEmail(
          tournament.name,
          playerData.name as string,
          rejectionNote
        ),
      });

      return NextResponse.json({ status: "REJECTED" });
    }
  },
);
