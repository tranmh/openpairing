/**
 * Team-registration approval logic, parallel to `approve-player.ts`. The
 * arbiter's PATCH route runs `approveTeamRegistration` inside one
 * `$transaction`; the pure helpers are unit-tested on their own.
 *
 * teamData envelope (written by the public register-team route):
 *   { name, shortName?, captainName?, players: [<player fields>...],
 *     _consents, _registrant, _preferredLocale, _userId }
 * `players` is in board order — index 0 becomes board 1.
 */
import { z } from "zod";
import { Prisma as PrismaNs } from "@/generated/prisma/client";
import { quoteFee, type FeeSettings } from "@/lib/fees/tiers";
import type { FeeStatus, Prisma, PrismaClient } from "@/generated/prisma/client";
import { teamRegistrationPlayerSchema } from "@/lib/validations/team-registration";
import {
  InvalidRegistrationDataError,
  readRegistrationEnvelope,
  resolveUserIdForRegistration,
  buildApprovedPlayerData,
  type RegistrationEnvelope,
} from "./approve-player";

type Executor = PrismaClient | Prisma.TransactionClient;

const storedTeamDataSchema = z.object({
  name: z.string().min(1).max(200),
  shortName: z.string().max(50).optional(),
  captainName: z.string().max(200).optional(),
  players: z.array(teamRegistrationPlayerSchema).min(1).max(20),
});

export type StoredTeamData = z.infer<typeof storedTeamDataSchema>;

/**
 * Parse `teamRegistration.teamData`. Throws `InvalidRegistrationDataError`
 * (same class the individual path uses) so routes answer 400 uniformly.
 */
export function parseTeamRegistrationData(
  registrationId: string,
  teamData: unknown,
): StoredTeamData {
  try {
    return storedTeamDataSchema.parse(teamData);
  } catch (err) {
    throw new InvalidRegistrationDataError(registrationId, err);
  }
}

export interface ApproveTeamContext {
  tournamentId: string;
  registrationId: string;
  email: string;
  defaultFeeStatus: FeeStatus;
  /** The tournament's prices and when the team registered (src/lib/fees/tiers.ts). */
  fees?: FeeSettings;
  registeredAt?: Date;
  /** Next free Team.startingRank (`nextTeamStartingRank`, read in the transaction under the Tournament row). */
  nextTeamRank: number;
  /** Next free Player.startingRank; players consume consecutive ranks. */
  nextPlayerRank: number;
  /** True when a non-PENDING round exists → snapshot atStart ratings. */
  roundsExist: boolean;
}

export interface ApprovedTeamResult {
  teamId: string;
  teamName: string;
  playerIds: string[];
}

/**
 * Materialize an approved team registration: Team row, one Player per roster
 * entry (via the shared `buildApprovedPlayerData` so team and individual
 * approvals cannot drift), TeamMember rows with boardNumber = roster order,
 * and the APPROVED status + teamId link on the TeamRegistration itself.
 * Call inside a `$transaction`.
 */
export async function approveTeamRegistration(
  tx: Executor,
  teamData: StoredTeamData,
  envelope: RegistrationEnvelope,
  ctx: ApproveTeamContext,
): Promise<ApprovedTeamResult> {
  const userId = await resolveUserIdForRegistration(
    tx,
    envelope.userId,
    ctx.email,
  );

  const team = await tx.team.create({
    data: {
      name: teamData.name,
      shortName: teamData.shortName || undefined,
      startingRank: ctx.nextTeamRank,
      tournamentId: ctx.tournamentId,
    },
  });

  const playerIds: string[] = [];
  for (let i = 0; i < teamData.players.length; i++) {
    const fee = ctx.fees && quoteFee(ctx.fees, teamData.players[i], ctx.registeredAt ?? new Date());
    const player = await tx.player.create({
      data: buildApprovedPlayerData(teamData.players[i], envelope, userId, {
        tournamentId: ctx.tournamentId,
        defaultFeeStatus: ctx.defaultFeeStatus,
        startingRank: ctx.nextPlayerRank + i,
        roundsExist: ctx.roundsExist,
        email: ctx.email,
        ...(fee ? { fee: { feeAmount: new PrismaNs.Decimal(fee.amount), feeTier: fee.reason } } : {}),
      }),
    });
    playerIds.push(player.id);
    await tx.teamMember.create({
      data: { teamId: team.id, playerId: player.id, boardNumber: i + 1 },
    });
  }

  await tx.teamRegistration.update({
    where: { id: ctx.registrationId },
    data: { status: "APPROVED", teamId: team.id },
  });

  return { teamId: team.id, teamName: team.name, playerIds };
}

export { readRegistrationEnvelope };
