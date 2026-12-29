/**
 * Phase B §B11: split a player off into their own User account.
 *
 * The trainer/parent (or admin) initiates this from /account/profile to
 * "graduate" a kid (or any player they manage) into an independent account.
 * Player rows + claimed PlayerProfile transfer to the new User; the kid
 * receives a USER_AUTH passwordless magic-link in their preferredLocale.
 *
 * See `docs/plans/returning-player-to-player-account.md` §B11 for the full
 * design spec including all rejection cases.
 */

import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { getEmailTranslations } from "@/lib/email/locale";
import { createUserAuthToken } from "@/lib/magic-link";
import { findOrCreatePlayerUser } from "./user-resolver";
import { findPlayersForProfileKey } from "./aggregate";
import { getServerBaseUrl } from "@/lib/url/server-base-url";

export type CallerRole = "PLAYER" | "ARBITER" | "ADMIN" | "SUPER_ADMIN";

// Local on purpose: this module stays free of auth-helpers (which pulls in
// next-auth) so its tests run without that mock surface.
const isAdminCaller = (role: CallerRole) =>
  role === "ADMIN" || role === "SUPER_ADMIN";

// Staff accounts (manage tier) must never become split targets: the split
// would graft Player rows onto an ARBITER/ADMIN/SUPER_ADMIN account and mail
// it a player magic link.
const isStaffRole = (role: string) =>
  role === "ARBITER" || role === "ADMIN" || role === "SUPER_ADMIN";

export interface SplitPlayerInput {
  callerUserId: string;
  callerRole: CallerRole;
  callerEmail: string;
  profileKey: string;
  newEmail: string;
  newName?: string;
}

export type SplitPlayerError =
  | "no_matching_players"
  | "split_to_self"
  | "profile_claimed_by_other"
  | "target_email_is_staff"
  | "concurrent_modification";

export type SplitPlayerResult =
  | {
      ok: true;
      newUserId: string;
      transferred: {
        players: number;
        profileClaim: boolean;
      };
    }
  | {
      ok: false;
      error: SplitPlayerError;
    };

const baseUrl = () => getServerBaseUrl();

/**
 * Internal sentinel: thrown inside the $transaction when an in-tx
 * conditional write detects that the pre-tx snapshot went stale (a Player
 * row changed owner, or the PlayerProfile claimant changed, between the
 * pre-flight reads and the transaction). Rolls the whole tx back; mapped
 * to the `concurrent_modification` error result.
 */
class SplitConflictError extends Error {
  constructor(detail: string) {
    super(`splitPlayer concurrent modification: ${detail}`);
    this.name = "SplitConflictError";
  }
}

export async function splitPlayer(input: SplitPlayerInput): Promise<SplitPlayerResult> {
  const callerEmail = input.callerEmail.toLowerCase().trim();
  const newEmail = input.newEmail.toLowerCase().trim();

  // Pre-flight: split-to-self has no semantic meaning.
  if (newEmail === callerEmail) {
    return { ok: false, error: "split_to_self" };
  }

  // Resolve target Player rows.
  //   - ADMIN  : look up Players by profileKey directly (no over-broad query).
  //   - PLAYER : intersect caller-owned Players with the profileKey match.
  let matching: Array<{
    id: string;
    tournamentId: string;
    preferredLocale: string;
    userId?: string | null;
  }>;
  if (isAdminCaller(input.callerRole)) {
    const byKey = await findPlayersForProfileKey(input.profileKey);
    matching = byKey.map((p) => ({
      id: p.id,
      tournamentId: p.tournamentId,
      preferredLocale: "de",
    }));
    // findPlayersForProfileKey doesn't return preferredLocale — fetch it
    // for the rows we'll touch so the welcome-email locale is correct.
    // userId is captured too: it pins each row's pre-tx owner so the in-tx
    // move can detect concurrent reassignment (TOCTOU guard).
    if (matching.length > 0) {
      const enriched = await db.player.findMany({
        where: { id: { in: matching.map((m) => m.id) } },
        select: { id: true, tournamentId: true, preferredLocale: true, userId: true },
        orderBy: { createdAt: "desc" },
      });
      matching = enriched;
    }
  } else {
    const playerRows = await db.player.findMany({
      where: { userId: input.callerUserId },
      select: {
        id: true,
        tournamentId: true,
        preferredLocale: true,
        fideId: true,
        pkz: true,
        dwzIndex: true,
        nationalId: true,
        email: true,
      },
      orderBy: { createdAt: "desc" },
    });
    matching = await filterByProfileKey(playerRows, input.profileKey);
  }

  if (matching.length === 0) {
    return { ok: false, error: "no_matching_players" };
  }

  // PlayerProfile ownership check.
  const profile = await db.playerProfile.findUnique({
    where: { profileKey: input.profileKey },
  });
  if (
    profile &&
    profile.claimedByUserId &&
    profile.claimedByUserId !== input.callerUserId &&
    !isAdminCaller(input.callerRole)
  ) {
    return { ok: false, error: "profile_claimed_by_other" };
  }

  // Target email gate.
  const existingTarget = await db.user.findUnique({ where: { email: newEmail } });
  if (existingTarget && isStaffRole(existingTarget.role)) {
    return { ok: false, error: "target_email_is_staff" };
  }

  // Find-or-create the target User (PLAYER, passwordless / unknowable hash).
  const targetUser = await findOrCreatePlayerUser(newEmail, input.newName);

  const targetPlayerIds = matching.map((p) => p.id);

  // Choose the locale of the most-recent (orderBy createdAt desc → first) Player row.
  const targetLocale = matching[0]?.preferredLocale ?? "de";

  // In-tx ownership predicate (TOCTOU guard): the pre-flight reads above are
  // not protected by the transaction, so every write re-asserts the snapshot
  // it was based on and aborts when a concurrent writer got there first.
  //   - PLAYER/ARBITER: pre-tx filter was `userId = callerUserId` → re-pin it.
  //   - admin tier: no caller-ownership filter existed; pin each row's
  //     *observed* owner instead so a concurrent reassignment still aborts
  //     the split.
  const moveWhere =
    isAdminCaller(input.callerRole)
      ? { OR: matching.map((m) => ({ id: m.id, userId: m.userId ?? null })) }
      : { id: { in: targetPlayerIds }, userId: input.callerUserId };

  try {
    await db.$transaction(async (tx) => {
      // 1. Move Player rows — conditional on unchanged ownership.
      const moved = await (tx as typeof db).player.updateMany({
        where: moveWhere,
        data: { userId: targetUser.id, email: newEmail },
      });
      if (moved.count !== targetPlayerIds.length) {
        throw new SplitConflictError(
          `expected to move ${targetPlayerIds.length} players, moved ${moved.count}`,
        );
      }

      // 2. Move PlayerProfile claim if it existed (or claim it for the new
      //    user if it was unclaimed). Conditional on the claimant we read
      //    pre-tx — a concurrent claim by a third user must abort, never be
      //    silently overwritten.
      if (profile) {
        const transferred = await (tx as typeof db).playerProfile.updateMany({
          where: { id: profile.id, claimedByUserId: profile.claimedByUserId },
          data: {
            claimedByUserId: targetUser.id,
            claimedAt: new Date(),
            consent: "OPT_IN",
          },
        });
        if (transferred.count === 0) {
          throw new SplitConflictError(
            "profile claimant changed between read and transfer",
          );
        }
      }

      // 3. Audit row in JobRun (existing infra — see prisma/schema.prisma).
      await (tx as typeof db).jobRun.create({
        data: {
          kind: "PLAYER_SPLIT",
          trigger: "MANUAL",
          status: "SUCCESS",
          finishedAt: new Date(),
          triggeredById: input.callerUserId,
          metadata: {
            profileKey: input.profileKey,
            fromUserId: input.callerUserId,
            toUserId: targetUser.id,
            playerCount: targetPlayerIds.length,
            callerRole: input.callerRole,
            newEmail,
          },
        },
      });
    });
  } catch (err) {
    if (err instanceof SplitConflictError) {
      console.warn(`[splitPlayer] aborted: ${err.message}`);
      return { ok: false, error: "concurrent_modification" };
    }
    throw err;
  }

  // 4. Welcome email — passwordless USER_AUTH magic-link. Best-effort.
  try {
    const tokenResult = await createUserAuthToken(newEmail);
    if ("token" in tokenResult) {
      const url = `${baseUrl()}/api/auth/email-link/verify?token=${tokenResult.token}`;
      // Greeting name: prefer caller-supplied name; fall back to email's
      // local-part (anything BUT a numeric FIDE-ID — never address a real
      // person by their identifier).
      const greetingName = input.newName?.trim() || newEmail.split("@")[0] || "there";
      const t = await getEmailTranslations(targetLocale, "email.splitPlayerWelcome");
      const html = welcomeHtml(
        t("greeting", { name: greetingName }),
        t("intro"),
        t("cta"),
        url,
      );
      await sendEmail({ to: newEmail, subject: t("subject"), html });
    }
  } catch (err) {
    // Email failures must NOT roll back the split — log and continue.
    console.error("[splitPlayer] welcome email failed:", err);
  }

  return {
    ok: true,
    newUserId: targetUser.id,
    transferred: {
      players: targetPlayerIds.length,
      profileClaim: !!profile,
    },
  };
}

async function filterByProfileKey<T extends { id: string }>(
  rows: T[],
  profileKey: string
): Promise<T[]> {
  if (rows.length === 0) return [];
  // Intersect caller-owned rows with rows that match the requested profileKey.
  const matching = await findPlayersForProfileKey(profileKey);
  return rows.filter((r) => matching.some((m) => m.id === r.id));
}

function welcomeHtml(
  greeting: string,
  intro: string,
  cta: string,
  url: string,
): string {
  return `<div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; padding: 24px;">
    <p>${greeting}</p>
    <p>${intro}</p>
    <p style="text-align: center; margin: 32px 0;">
      <a href="${url}" style="display: inline-block; padding: 12px 24px; background: #18181b; color: #fff; text-decoration: none; border-radius: 6px;">${cta}</a>
    </p>
  </div>`;
}
