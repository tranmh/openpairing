import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { bulkRegistrationActionSchema } from "@/lib/validations/registration";
import { sendEmail } from "@/lib/email";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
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
import { insertLateEntryByes, lockMissedRounds } from "@/lib/late-entry/apply";
import { fillFreedPlaces } from "@/lib/registration/waitlist";
import { nextStartingRank } from "@/lib/starting-rank";
import { decideLateEntry } from "@/lib/late-entry/check";
import { loadLateEntryContext, type LateEntryContext } from "@/lib/late-entry/context";
import type { LateEntryNotice } from "@/lib/late-entry/missed-rounds";
import type { Prisma, Registration } from "@/generated/prisma/client";
import {
  InvalidRegistrationDataError,
  parseRegistrationPlayerData,
  readRegistrationEnvelope,
  resolveUserIdForRegistration,
  buildApprovedPlayerData,
  autoClaimProfileForApproval,
} from "@/lib/registration/approve-player";
import type { RegistrationFormValues } from "@/lib/validations/registration";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/registrations/bulk",
  { ns: "common", validation: { ns: "apiError", key: "invalidData" }, onError: lateEntryConflictResponse },
  async (request, { id }) => {
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    const body = await parseBody(request, bulkRegistrationActionSchema, {
      ns: "apiError",
      key: "invalidData",
    });
    const { ids, status, rejectionNote, missedRounds = [] } = body;

    const tournament = await db.tournament.findUniqueOrThrow({
      where: { id },
      select: { id: true, name: true, publicSlug: true, defaultFeeStatus: true, isTestCopy: true },
    });

    const registrations = await db.registration.findMany({
      where: {
        id: { in: ids },
        tournamentId: id,
        status: "PENDING",
      },
    });

    if (registrations.length === 0) {
      return NextResponse.json(
        { error: tApi("noPendingRegistrations") },
        { status: 404 }
      );
    }

    let processed = 0;
    // Late entry (an approval after the start): its context, the bye rows
    // written, the notice of the answer.
    let lateEntry: LateEntryContext | null = null;
    let lateEntryNotice: LateEntryNotice | null = null;
    let byeRows = 0;

    if (status === "APPROVED") {
      // Validate every row's playerData up front — one malformed row must
      // reject the whole batch (400) rather than 500 mid-loop after some
      // rows already committed. The UI has no per-row error affordance
      // (single toast for the whole bulk action), so partial success would
      // be silently invisible to the arbiter.
      const parsedByRegistrationId = new Map<string, RegistrationFormValues>();
      for (const reg of registrations) {
        try {
          parsedByRegistrationId.set(
            reg.id,
            parseRegistrationPlayerData(reg.id, reg.playerData),
          );
        } catch (err) {
          if (err instanceof InvalidRegistrationDataError) {
            return NextResponse.json(
              { error: tApi("registrationDataInvalid") },
              { status: 400 }
            );
          }
          throw err;
        }
      }

      // Late entry: snapshot atStart at insert when R1 has already fired.
      // PENDING rounds are placeholders from import / restore — exclude.
      // See docs/plans/freeze-rating-at-tournament-start.md.
      const roundsExist = await db.round.count({ where: { tournamentId: id, status: { not: "PENDING" } } });

      // Late entry (docs/plans/arbiter-flexibility.md, Phase 4), as the
      // single approval and `POST …/players/bulk`: every approved entrant
      // gets the same missed rounds as bye rows; the FIDE-mode rule; the
      // not-paired notice of a fixed schedule.
      lateEntry = roundsExist > 0 ? await loadLateEntryContext(id, "player") : null;
      const decision = await requireLateEntryOk(
        lateEntry
          ? decideLateEntry({ ctx: lateEntry, missedRounds, acks: parseAcknowledgements({ searchParams: ackSearchParams(request), body }) })
          : missedRounds.length > 0
            ? { kind: "invalid", violation: { key: "missedRoundsNotApplicable", params: {} } }
            : { kind: "ok", fideRevoke: false, notice: null },
        id,
      );
      lateEntryNotice = decision.notice;
      if (decision.fideRevoke) await createAutoBackup(id, "BLOCK_OVERRIDE");

      const baseUrl = getServerBaseUrl();
      const slug = tournament.publicSlug || tournament.id;
      const portalUrl = `${baseUrl}/public/tournaments/${slug}/portal`;

      // One registration: its Player row and its status flip.
      const approveOne = async (tx: Prisma.TransactionClient, reg: Registration, startingRank: number) => {
        const envelope = readRegistrationEnvelope(reg.playerData);
        const userIdForPlayer = await resolveUserIdForRegistration(
          tx,
          envelope.userId,
          reg.email,
          envelope.addressUnverified,
        );

        const created = await tx.player.create({
          data: buildApprovedPlayerData(parsedByRegistrationId.get(reg.id)!, envelope, userIdForPlayer, {
            tournamentId: id,
            defaultFeeStatus: tournament.defaultFeeStatus,
            startingRank,
            roundsExist: roundsExist > 0,
            email: reg.email,
            fee: reg,
          }),
        });

        await tx.registration.update({
          where: { id: reg.id },
          data: { status: "APPROVED", playerId: created.id },
        });

        return { reg, player: created, userIdForPlayer, registrant: envelope.registrant };
      };

      // After the commit: the Phase B §B4 auto-claim — best-effort,
      // non-blocking, same as the single-approval route; deliberately outside
      // the transaction so a claim-side failure never rolls back an approval
      // that already committed — and the registrant's e-mail.
      const notifyApproved = async ({ reg, player, userIdForPlayer, registrant }: Awaited<ReturnType<typeof approveOne>>) => {
        await autoClaimProfileForApproval(userIdForPlayer, registrant, {
          fideId: player.fideId,
          pkz: player.pkz,
          dwzIndex: player.dwzIndex,
          nationalId: player.nationalId,
          email: player.email,
        });

        // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) never mails.
        if (!tournament.isTestCopy) await sendEmail({
          to: reg.email,
          subject: `${(await getTranslations("email"))("registrationApprovedSubject")} - ${tournament.name}`,
          html: await registrationApprovedEmail(
            tournament.name,
            parsedByRegistrationId.get(reg.id)!.name,
            portalUrl
          ),
        });
      };

      // The whole batch is one transaction (F-B9): a refusal or a failure on
      // any row — a round reopened meanwhile (409 MISSED_ROUNDS_CONFLICT), the
      // tournament finished meanwhile (409 ENTRY_TOURNAMENT_COMPLETED, read
      // under the Tournament row), a constraint error — approves nobody and
      // sends no e-mail. Approvals committed one by one once left the first
      // rows approved behind an answer that did not say which.
      const approvedAll = await db.$transaction(async (tx) => {
        // The missed rounds first (global lock order: Round rows before the new
        // entrants' rows, which hold the Tournament row's key share).
        if (missedRounds.length > 0) await lockMissedRounds(tx, id, missedRounds.map((m) => m.roundNumber));
        // The starting ranks under the Tournament row (FINDING-11).
        let nextRank = await nextStartingRank(tx, id, registrations.length);
        const approved: Awaited<ReturnType<typeof approveOne>>[] = [];
        for (const reg of registrations) {
          const one = await approveOne(tx, reg, nextRank++);
          if (missedRounds.length > 0) {
            // Rounds locked inside the writer (each call locks the same rounds, in order).
            byeRows += (await insertLateEntryByes(tx, { tournamentId: id, playerId: one.player.id, missedRounds })).length;
          }
          approved.push(one);
        }
        if (decision.fideRevoke) {
          // The Tournament row (revoke) last.
          await logAudit(
            {
              tournamentId: id,
              actor: userActor(authResult.session),
              type: "BLOCK_OVERRIDDEN",
              entity: { type: "tournament", id },
              meta: { block: "LATE_ENTRY_FIDE_BYE", action: "bulkApproveRegistrations" },
            },
            tx,
          );
          await revokeFideMode(tx, id, userActor(authResult.session), "LATE_ENTRY_BYE");
        }
        return approved;
      }, TOURNAMENT_WRITE_TX);
      for (const approved of approvedAll) {
        await notifyApproved(approved);
        processed++;
      }
    } else {
      await db.registration.updateMany({
        where: { id: { in: registrations.map((r) => r.id) } },
        data: { status: "REJECTED", rejectionNote },
      });
      await fillFreedPlaces(id);

      for (const reg of registrations) {
        const playerData = reg.playerData as Record<string, unknown>;
        // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) never mails.
        if (!tournament.isTestCopy) await sendEmail({
          to: reg.email,
          subject: `${(await getTranslations("email"))("registrationRejectedSubject")} - ${tournament.name}`,
          html: await registrationRejectedEmail(
            tournament.name,
            playerData.name as string,
            rejectionNote
          ),
        });
      }

      processed = registrations.length;
    }

    // Single bulk audit row per call — keeps the activity feed readable when
    // arbiters batch-approve a hundred late registrations.
    await logAudit({
      tournamentId: id,
      actor: userActor(authResult.session),
      type: status === "APPROVED" ? "REGISTRATION_APPROVED" : "REGISTRATION_REJECTED",
      entity: { type: "tournament", id },
      meta: {
        bulk: true,
        processed,
        status,
        registrationIds: registrations.map((r) => r.id),
        ...(status === "REJECTED" && rejectionNote ? { rejectionNote: rejectionNote.slice(0, 200) } : {}),
        ...(status === "APPROVED" && missedRounds.length > 0 ? { lateEntry: true, missedRounds, byeRows } : {}),
      },
    });

    const notice = lateEntry ? await noticePayload(lateEntryNotice, id) : null;
    return NextResponse.json({ processed, status, ...(lateEntry ? { missedRounds, notice } : {}) });
  },
);
