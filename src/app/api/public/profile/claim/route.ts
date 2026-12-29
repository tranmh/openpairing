import { NextResponse } from "next/server";
import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { fireBadgeSyncForProfile } from "@/lib/badges/fire";
import { generateToken, hashToken, MAGIC_LINK_TTL_MS } from "@/lib/magic-link";
import { sendEmail } from "@/lib/email";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import { findOrCreatePlayerUser } from "@/lib/profile/user-resolver";
import { consumeRateLimit } from "@/lib/rate-limit";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { pass, readJson, route, validate } from "@/lib/api/route";
import { offlineFeatureRefusal } from "@/app/api/offline/_refusal";

// Per-IP rate limit for the by-code claim path. The 6-char claimCode has
// only ~31 bits of entropy and is reset only on a successful claim, so
// without a per-IP cap an attacker could iterate the space at API speed.
const CLAIM_CODE_RATE_LIMIT_MAX = 10;
const CLAIM_CODE_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
// Per-IP rate limit for the by-email claim path. Every matching request
// sends a claim link to the victim's ON-FILE address and creates a
// MagicLinkToken row directly (bypassing createMagicLinkToken's per-email
// hourly cap), and the inputs (FIDE/national ID + birth year) are public
// knowledge — without a cap this is an unauthenticated mail-bomb and
// token-row flood vector. Mirrors the by-code limits.
const CLAIM_EMAIL_RATE_LIMIT_MAX = 10;
const CLAIM_EMAIL_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
// Phase C: PLAYER Users have `passwordHash = null` and authenticate
// exclusively via the USER_AUTH magic-link path. The unknowable-bcrypt
// fallback is retired — see /api/auth/email-link for the replacement.

const emailSchema = z.object({
  mode: z.literal("email"),
  profileKey: z.string().min(1),
  fideId: z.string().optional(),
  nationalId: z.string().optional(),
  birthYear: z.number().int().optional(),
});

const codeSchema = z.object({
  mode: z.literal("code"),
  claimCode: z.string().length(6),
  email: z.string().email(),
});

export const POST = route(
  "POST /api/public/profile/claim",
  {
    ns: "apiError",
    // Every failure the handler throws — a DB error included — has always
    // answered 400 invalidRequest (no details, no alert); keep that contract.
    onError: async (error) => {
      console.error("[profile claim] error:", error);
      const t = await getTranslations("apiError");
      return NextResponse.json({ error: t("invalidRequest") }, { status: 400 });
    },
  },
  async (request) => {
    const t = await getTranslations("apiError");
    // A JSON `null` body makes `body.mode` throw → onError → 400 invalidRequest, as before.
    const body = (await readJson(request, { ns: "apiError", key: "invalidRequest" })) as {
      mode?: unknown;
    };

    if (body.mode === "email") {
      // The offline version sends no mail: the explained refusal (finding 11).
      pass(await offlineFeatureRefusal("mail"));
      const ip =
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        request.headers.get("x-real-ip") ||
        "unknown";
      const rl = await consumeRateLimit(
        `profile-claim-email:${ip}`,
        CLAIM_EMAIL_RATE_LIMIT_MAX,
        CLAIM_EMAIL_RATE_LIMIT_WINDOW_MS,
      );
      if (!rl.allowed) {
        return NextResponse.json(
          { error: t("tooManyRequests") },
          { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
        );
      }

      const { profileKey, fideId, nationalId, birthYear } = validate(emailSchema, body, {
        ns: "apiError",
        key: "invalidRequest",
        details: false,
      });

      // Find a Player row matching the identity claim AND with an email
      const candidates = await db.player.findMany({
        where: {
          OR: [
            fideId ? { fideId } : undefined,
            nationalId ? { nationalId } : undefined,
          ].filter(Boolean) as Array<{ fideId?: string; nationalId?: string }>,
          email: { not: null },
        },
        select: {
          id: true,
          email: true,
          fideId: true,
          pkz: true,
          dwzIndex: true,
          nationalId: true,
          birthDate: true,
        },
      });

      // Birth-year cross-check (knowledge factor). When the candidate has a
      // birthDate on file, the request MUST supply the matching birthYear —
      // otherwise possession of a public FIDE/national ID plus control of
      // any historical on-file email would suffice to trigger the claim
      // link. Candidates without a birthDate can still match without a
      // birthYear (they could never claim otherwise). The claim form sends
      // birthYear: 0 when the field is empty; 0 is treated as absent.
      const matched = candidates.find((p) => {
        if (!p.birthDate) return true;
        if (!birthYear) return false;
        return p.birthDate.getFullYear() === birthYear;
      });
      if (!matched || !matched.email) {
        return NextResponse.json({ error: t("noMatchingEmailOnFile") }, { status: 404 });
      }

      const derivedKey = derivePlayerProfileKey(matched);
      if (derivedKey !== profileKey) {
        return NextResponse.json({ error: t("profileKeyMismatch") }, { status: 400 });
      }

      // Defense in depth: refuse to even send the claim link when the
      // profile is already claimed by a different user (same invariant the
      // by-code path enforces with its 409). The confirm page re-checks
      // this, but the email should never go out in the first place. The
      // eventual claimer is whoever controls the on-file email, so "same
      // user" means the current owner's User email equals that address.
      const existingProfile = await db.playerProfile.findUnique({
        where: { profileKey },
        include: { claimedByUser: { select: { email: true } } },
      });
      if (
        existingProfile?.claimedByUserId &&
        existingProfile.claimedByUser?.email?.toLowerCase().trim() !==
          matched.email.toLowerCase().trim()
      ) {
        return NextResponse.json({ error: t("profileAlreadyClaimed") }, { status: 409 });
      }

      // Issue PROFILE_CLAIM-scoped magic link
      const rawToken = generateToken();
      const tokenHash = hashToken(rawToken);
      await db.magicLinkToken.create({
        data: {
          email: matched.email,
          tokenHash,
          scope: "PROFILE_CLAIM",
          profileKey,
          expiresAt: new Date(Date.now() + MAGIC_LINK_TTL_MS.PROFILE_CLAIM),
        },
      });

      const baseUrl = getServerBaseUrl();
      const magicLinkUrl = `${baseUrl}/public/profile/claim/confirm?t=${rawToken}`;
      await sendEmail({
        to: matched.email,
        subject: "Claim your profile",
        html: `<p>Click to claim profile <strong>${profileKey}</strong>:</p><p><a href="${magicLinkUrl}">${magicLinkUrl}</a></p>`,
      });
      return NextResponse.json({ magicLinkUrl: "(sent)" });
    }

    if (body.mode === "code") {
      const ip =
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        request.headers.get("x-real-ip") ||
        "unknown";
      const rl = await consumeRateLimit(
        `profile-claim-code:${ip}`,
        CLAIM_CODE_RATE_LIMIT_MAX,
        CLAIM_CODE_RATE_LIMIT_WINDOW_MS,
      );
      if (!rl.allowed) {
        return NextResponse.json(
          { error: t("tooManyRequests") },
          { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
        );
      }

      const { claimCode, email } = validate(codeSchema, body, {
        ns: "apiError",
        key: "invalidRequest",
        details: false,
      });
      const normalizedEmail = email.toLowerCase().trim();
      const player = await db.player.findFirst({
        where: { claimCode },
        select: {
          id: true,
          email: true,
          fideId: true,
          pkz: true,
          dwzIndex: true,
          nationalId: true,
        },
      });
      if (!player) return NextResponse.json({ error: t("invalidClaimCode") }, { status: 404 });

      // If the Player has NO on-file email, the by-code path alone is
      // insufficient — the 6-char code is too weak to be a sole credential.
      // The arbiter is the only party who can issue such claims today via
      // the WALK_IN_PORTAL token (a 96-byte secret on a per-player slip).
      // Refuse the by-code claim for emailless players entirely.
      if (!player.email) {
        return NextResponse.json({ error: t("invalidClaimCode") }, { status: 404 });
      }

      // If the Player has an on-file email, the supplied email MUST match.
      // Otherwise an attacker who possesses (or photographs) a printed claim
      // slip could rebind the player's profile to an arbitrary attacker email.
      if (player.email.toLowerCase().trim() !== normalizedEmail) {
        return NextResponse.json({ error: t("invalidClaimCode") }, { status: 404 });
      }

      const profileKey = derivePlayerProfileKey({ ...player, email: normalizedEmail });
      if (!profileKey) return NextResponse.json({ error: t("cannotDeriveProfileKey") }, { status: 400 });

      // Refuse to re-bind a profile that is already claimed by a different
      // user. The legitimate owner must initiate transfer themselves.
      const existing = await db.playerProfile.findUnique({ where: { profileKey } });

      // Find or create User for this email; create the PlayerProfile and
      // bind it. findOrCreatePlayerUser is idempotent under concurrent
      // submissions: a bare findUnique→create here raced into P2002 when two
      // claim clicks arrived together — the helper absorbs that by re-reading
      // the winning row (see src/lib/profile/user-resolver.ts). It also sets
      // the Phase-C passwordless defaults (role PLAYER, passwordHash null).
      const user = await findOrCreatePlayerUser(normalizedEmail);

      if (existing && existing.claimedByUserId && existing.claimedByUserId !== user.id) {
        return NextResponse.json({ error: t("profileAlreadyClaimed") }, { status: 409 });
      }

      const profile = await db.playerProfile.upsert({
        where: { profileKey },
        create: {
          profileKey,
          claimedByUserId: user.id,
          claimedAt: new Date(),
          consent: "OPT_IN",
        },
        update: {
          claimedByUserId: user.id,
          claimedAt: new Date(),
          consent: "OPT_IN",
        },
      });

      // Burn the claim code so it can't be reused
      await db.player.update({ where: { id: player.id }, data: { claimCode: null } });

      // The badges earned before the claim (D2); fire-and-forget.
      fireBadgeSyncForProfile(profile.id, profileKey);

      return NextResponse.json({ profile });
    }

    return NextResponse.json({ error: t("invalidMode") }, { status: 400 });
  },
);
