/**
 * Requests to join a club (docs/plans/one-tournament-stages-weights-profile.md,
 * 5.1): the one definition of the states an account can be in, and the
 * writers. Who decides: the club's admins and its creator.
 */
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

/** Refusals of the routes: message `clubJoin.errors.<code>` (registered in lib-message-keys.test.ts). */
export const CLUB_JOIN_ERRORS = ["closed", "pending", "member", "tooMany", "memberTaken"] as const;
export type ClubJoinError = (typeof CLUB_JOIN_ERRORS)[number];

export type JoinState = { state: "member" } | { state: "pending"; requestedAt: Date } | { state: "declined" } | { state: "none" };

export async function loadJoinState(clubId: string, userId: string): Promise<JoinState> {
  const [member, request] = await Promise.all([
    db.clubMember.findFirst({ where: { clubId, userId, active: true }, select: { id: true } }),
    db.clubJoinRequest.findUnique({ where: { clubId_userId: { clubId, userId } }, select: { status: true, requestedAt: true } }),
  ]);
  if (member) return { state: "member" };
  if (request?.status === "PENDING") return { state: "pending", requestedAt: request.requestedAt };
  return { state: request?.status === "DECLINED" ? "declined" : "none" };
}

/** Open a request; null = sent. The unique row per club and account keeps a second one out, also in a race. */
export async function openJoinRequest(clubId: string, userId: string, message: string | null): Promise<ClubJoinError | null> {
  const { state } = await loadJoinState(clubId, userId);
  if (state === "member" || state === "pending") return state;
  const fresh = { message, status: "PENDING", requestedAt: new Date(), decidedAt: null } as const;
  const created = await db.clubJoinRequest.createMany({ data: { clubId, userId, ...fresh }, skipDuplicates: true });
  if (created.count > 0) return null;
  const again = await db.clubJoinRequest.updateMany({ where: { clubId, userId, status: { not: "PENDING" } }, data: fresh });
  return again.count > 0 ? null : "pending";
}

export async function withdrawJoinRequest(clubId: string, userId: string): Promise<boolean> {
  const { count } = await db.clubJoinRequest.updateMany({ where: { clubId, userId, status: "PENDING" }, data: { status: "WITHDRAWN", decidedAt: new Date() } });
  return count > 0;
}

/** An account that became a member another way (invitation link) has no open request any more. */
export function closeJoinRequest(tx: Prisma.TransactionClient, clubId: string, userId: string) {
  return tx.clubJoinRequest.updateMany({ where: { clubId, userId, status: "PENDING" }, data: { status: "ACCEPTED", decidedAt: new Date() } });
}

class Refused extends Error {
  constructor(readonly code: ClubJoinError) {
    super(code);
  }
}

/** Accept or decline; the code of a refusal, else whose request it was. `memberId`: an existing member without an account. */
export async function decideJoinRequest(input: { clubId: string; requestId: string; accept: boolean; memberId?: string | null }): Promise<{ refused: ClubJoinError } | { userId: string }> {
  const { clubId, requestId, accept, memberId } = input;
  try {
    return await db.$transaction(async (tx) => {
      const { count } = await tx.clubJoinRequest.updateMany({
        where: { id: requestId, clubId, status: "PENDING" },
        data: { status: accept ? "ACCEPTED" : "DECLINED", decidedAt: new Date() },
      });
      if (count === 0) throw new Refused("closed");
      const { user } = await tx.clubJoinRequest.findUniqueOrThrow({ where: { id: requestId }, select: { user: { select: { id: true, name: true } } } });
      if (!accept || (await tx.clubMember.updateMany({ where: { clubId, userId: user.id }, data: { active: true } })).count > 0) return { userId: user.id };
      if (!memberId) {
        await tx.clubMember.create({ data: { clubId, name: user.name, userId: user.id } });
        return { userId: user.id };
      }
      const linked = await tx.clubMember.updateMany({
        where: { id: memberId, clubId, userId: null, active: true },
        data: { userId: user.id, inviteTokenHash: null, inviteExpiresAt: null },
      });
      if (linked.count === 0) throw new Refused("memberTaken");
      return { userId: user.id };
    });
  } catch (err) {
    if (err instanceof Refused) return { refused: err.code };
    throw err;
  }
}

/** The open requests of a club, the oldest first. */
export function loadOpenJoinRequests(clubId: string) {
  return db.clubJoinRequest.findMany({
    where: { clubId, status: "PENDING" },
    orderBy: { requestedAt: "asc" },
    select: { id: true, message: true, requestedAt: true, user: { select: { name: true } } },
  });
}

/** The clubs the user is responsible for that have open requests. */
export async function loadClubsWithJoinRequests(userId: string) {
  const clubs = await db.leagueClub.findMany({
    where: { joinRequests: { some: { status: "PENDING" } }, OR: [{ createdById: userId }, { officials: { some: { userId, role: "CLUB_ADMIN" } } }] },
    orderBy: { name: "asc" },
    select: { id: true, name: true, _count: { select: { joinRequests: { where: { status: "PENDING" } } } } },
  });
  return clubs.map(({ _count, ...club }) => ({ ...club, open: _count.joinRequests }));
}
