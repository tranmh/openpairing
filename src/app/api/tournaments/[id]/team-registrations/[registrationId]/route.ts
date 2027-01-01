import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { teamRegistrationApprovalSchema } from "@/lib/validations/registration";
import { sendEmail } from "@/lib/email";
import {
  registrationApprovedEmail,
  registrationRejectedEmail,
} from "@/lib/email-templates";
import { logAudit, userActor } from "@/lib/audit";
import { feeSettings } from "@/lib/fees/tiers";
import { fillFreedPlaces } from "@/lib/registration/waitlist";
import { authed, parseBody, route } from "@/lib/api/route";
import { lateEntryConflictResponse, noticePayload, requireLateEntryOk } from "@/lib/api/late-entry";
import { applyTeamMissedRounds, lockMissedRounds } from "@/lib/late-entry/apply";
import { decideLateEntry } from "@/lib/late-entry/check";
import { loadLateEntryContext } from "@/lib/late-entry/context";
import { nextStartingRank, nextTeamStartingRank } from "@/lib/starting-rank";
import {
  InvalidRegistrationDataError,
  readRegistrationEnvelope,
} from "@/lib/registration/approve-player";
import {
  parseTeamRegistrationData,
  approveTeamRegistration,
} from "@/lib/registration/approve-team";

type Params = { id: string; registrationId: string };

/**
 * Approve or reject a captain-submitted team registration. Approval
 * materializes Team + Player + TeamMember rows (board order = roster order)
 * in one transaction — see src/lib/registration/approve-team.ts and
 * docs/plans/team-captain-registration.md.
 */
export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/team-registrations/[registrationId]",
  { ns: "common", validation: { ns: "apiError", key: "invalidData" }, onError: lateEntryConflictResponse },
  async (request, { id, registrationId }) => {
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    const { status, rejectionNote, missedRounds = [] } = await parseBody(request, teamRegistrationApprovalSchema, {
      ns: "apiError",
      key: "invalidData",
    });

    const registration = await db.teamRegistration.findUnique({
      where: { id: registrationId },
    });

    if (!registration || registration.tournamentId !== id) {
      return NextResponse.json(
        { error: tApi("teamRegistrationNotFound") },
        { status: 404 }
      );
    }

    if (registration.status !== "PENDING") {
      return NextResponse.json(
        { error: tApi("registrationAlreadyProcessed") },
        { status: 409 }
      );
    }

    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { id: true, name: true, publicSlug: true, defaultFeeStatus: true, entryFeeAmount: true, entryFeeTiers: true, dateFrom: true, boardCount: true, pointsForBye: true, isTestCopy: true },
    });

    if (!tournament) {
      return NextResponse.json(
        { error: tE("tournamentNotFound") },
        { status: 404 }
      );
    }

    if (status === "APPROVED") {
      let teamData;
      try {
        teamData = parseTeamRegistrationData(registrationId, registration.teamData);
      } catch (err) {
        if (err instanceof InvalidRegistrationDataError) {
          return NextResponse.json(
            { error: tApi("registrationDataInvalid") },
            { status: 400 }
          );
        }
        throw err;
      }

      const envelope = readRegistrationEnvelope(registration.teamData);

      // Late-entry snapshot check, same rule as the individual approval route
      // (PENDING rounds are placeholders — exclude). The next free ranks are
      // read in the transaction, under the Tournament row (F-A1).
      const roundsExist = await db.round.count({ where: { tournamentId: id, status: { not: "PENDING" } } });

      // A late team (docs/plans/arbiter-flexibility.md, Phase 4), as
      // `POST …/teams`: Swiss team — the missed rounds as team byes (BYE or
      // ZERO_POINT_BYE, no half-point bye); a team round robin / knockout
      // answers the not-paired notice. FIDE mode is Swiss-individual only.
      const lateEntry = await loadLateEntryContext(id, "team");
      const started = lateEntry !== null && lateEntry.situation.kind !== "before-start";
      const decision = await requireLateEntryOk(
        lateEntry
          ? decideLateEntry({ ctx: lateEntry, missedRounds, acks: new Set() })
          : { kind: "ok", fideRevoke: false, notice: null },
        id,
      );

      const result = await db.$transaction(async (tx) => {
        // The missed rounds first (global lock order: Round rows before the new
        // entrant's row, which holds the Tournament row's key share).
        await lockMissedRounds(tx, id, missedRounds.map((m) => m.roundNumber));
        const approved = await approveTeamRegistration(tx, teamData, envelope, {
          tournamentId: id,
          registrationId,
          email: registration.email,
          defaultFeeStatus: tournament.defaultFeeStatus,
          fees: feeSettings(tournament),
          registeredAt: registration.createdAt,
          nextTeamRank: await nextTeamStartingRank(tx, id),
          nextPlayerRank: await nextStartingRank(tx, id),
          roundsExist: roundsExist > 0,
        });

        // The new roster (board = roster order) sits on the bye boards.
        // Rounds locked inside the writer.
        const changes = await applyTeamMissedRounds(tx, {
          tournament: { id, boardCount: tournament.boardCount, pointsForBye: tournament.pointsForBye },
          teamId: approved.teamId,
          lineup: approved.playerIds.map((playerId, i) => ({ playerId, boardNumber: i + 1, active: true })),
          changes: missedRounds,
        });

        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "TEAM_REGISTRATION_APPROVED",
            entity: { type: "teamRegistration", id: registrationId },
            before: { status: "PENDING" },
            after: { status: "APPROVED", teamId: approved.teamId },
            meta: {
              teamName: approved.teamName,
              playerCount: approved.playerIds.length,
              ...(changes.length > 0 ? { lateEntry: true, missedRounds: changes } : {}),
            },
          },
          tx,
        );

        return { ...approved, changes };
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
          result.teamName,
          portalUrl
        ),
      });

      const notice = await noticePayload(decision.notice, id);
      return NextResponse.json({
        status: "APPROVED",
        teamId: result.teamId,
        ...(started ? { missedRounds: result.changes, notice } : {}),
      });
    } else {
      await db.$transaction(async (tx) => {
        await tx.teamRegistration.update({
          where: { id: registrationId },
          data: { status: "REJECTED", rejectionNote },
        });

        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "TEAM_REGISTRATION_REJECTED",
            entity: { type: "teamRegistration", id: registrationId },
            before: { status: "PENDING" },
            after: { status: "REJECTED" },
            meta: { rejectionNote: rejectionNote?.slice(0, 200) },
          },
          tx,
        );
      });

      await fillFreedPlaces(id);

      const teamData = registration.teamData as Record<string, unknown>;
      // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) never mails.
      if (!tournament.isTestCopy) await sendEmail({
        to: registration.email,
        subject: `${(await getTranslations("email"))("registrationRejectedSubject")} - ${tournament.name}`,
        html: await registrationRejectedEmail(
          tournament.name,
          (teamData.name as string) ?? "",
          rejectionNote
        ),
      });

      return NextResponse.json({ status: "REJECTED" });
    }
  },
);
