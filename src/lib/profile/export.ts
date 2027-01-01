import crypto from "node:crypto";
import { db } from "@/lib/db";
import { findPlayersForProfileKey, aggregateTournaments } from "./aggregate";

export interface ProfileExportPayload {
  schemaVersion: 1;
  generatedAt: string;
  profileKey: string;
  profile: {
    publicSlug: string | null;
    displayName: string | null;
    bio: string | null;
    consent: "NONE" | "OPT_IN" | "OPT_OUT";
    claimedAt: string | null;
  } | null;
  players: Array<{
    id: string;
    name: string;
    tournamentId: string;
    ratingNational: number;
    profileConsent: "NONE" | "OPT_IN" | "OPT_OUT";
  }>;
  tournaments: Array<{
    tournamentId: string;
    tournamentName: string;
    tournamentDate: string | null;
    totalGames: number;
    wins: number;
    draws: number;
    losses: number;
  }>;
  highlights: Array<{ id: string; type: string; payload: unknown; createdAt: string }>;
  badges: Array<{ id: string; type: string; payload: unknown; awardedAt: string }>;
  /**
   * The result disputes the person raised: as a player (portal), and — team
   * leagues, Phase 5 review m23 — as a team official of a league match
   * (`raisedByUserId` = the account that claimed this profile; `side` the
   * team's side).
   */
  disputes: Array<{ id: string; status: string; reason: string; createdAt: string; raisedAs?: "player" | "teamOfficial"; side?: string | null }>;
  emails: Array<{ kind: string; sentAt: string }>;
}

export interface SignedExport {
  payload: ProfileExportPayload;
  signature: string;
}

function getSecret(): string {
  // Production must fail closed — see security note in
  // src/lib/email/preferences.ts.
  const explicit = process.env.NEXTAUTH_SECRET;
  if (explicit) return explicit;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "NEXTAUTH_SECRET must be set in production — refusing to sign profile-export payloads with a known constant",
    );
  }
  return "dev-export-secret";
}

export function signPayload(payload: ProfileExportPayload): string {
  // Canonicalize: deterministic JSON.stringify (alphabetical keys at root depth).
  // For this scale we accept JSON.stringify's default key order, which is stable
  // for objects with string keys. If a future spec demands strict canonicalization,
  // swap for json-canonicalize.
  const json = JSON.stringify(payload);
  return crypto.createHmac("sha256", getSecret()).update(json).digest("base64url");
}

export function verifyPayload(signed: SignedExport): boolean {
  const expected = signPayload(signed.payload);
  const expectedBuf = Buffer.from(expected);
  const actualBuf = Buffer.from(signed.signature);
  // timingSafeEqual THROWS (RangeError) on length mismatch — a truncated or
  // otherwise malformed signature must verify as false, not crash the caller.
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export async function buildExport(profileKey: string): Promise<SignedExport | null> {
  // GDPR access: the rows of test copies are personal data too (the
  // tournament list below stays the real one).
  const players = await findPlayersForProfileKey(profileKey, { includeTestCopies: true });
  if (players.length === 0) return null;

  const playerIds = players.map((p) => p.id);
  const profile = await db.playerProfile.findUnique({ where: { profileKey } });
  // The person's own export is no dashboard: the public aggregate, a captain
  // result awaiting approval in a division that does not release results is
  // not in the counts (team leagues, Phase 6 item 7) until the director
  // approves it.
  const tournaments = await aggregateTournaments(profileKey, { publicView: true, includeUnpublished: true });

  const [highlights, badges, disputes, reminderRows] = await Promise.all([
    db.highlight.findMany({
      where: { playerId: { in: playerIds } },
      orderBy: { createdAt: "asc" },
    }),
    profile
      ? db.achievementBadge.findMany({
          where: { profileId: profile.id },
          orderBy: { awardedAt: "asc" },
        })
      : Promise.resolve([]),
    db.resultDispute.findMany({
      where: profile?.claimedByUserId
        ? { OR: [{ raisedByPlayerId: { in: playerIds } }, { raisedByUserId: profile.claimedByUserId }] }
        : { raisedByPlayerId: { in: playerIds } },
      orderBy: { createdAt: "asc" },
    }),
    db.reminderSent.findMany({
      where: { email: { in: players.map((p) => p.email).filter((e): e is string => !!e) } },
      orderBy: { sentAt: "asc" },
    }),
  ]);

  const payload: ProfileExportPayload = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    profileKey,
    profile: profile
      ? {
          publicSlug: profile.publicSlug,
          displayName: profile.displayName,
          bio: profile.bio,
          consent: profile.consent,
          claimedAt: profile.claimedAt?.toISOString() ?? null,
        }
      : null,
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      tournamentId: p.tournamentId,
      ratingNational: p.ratingNational,
      profileConsent: p.profileConsent,
    })),
    tournaments: tournaments.map((t) => ({
      tournamentId: t.tournamentId,
      tournamentName: t.tournamentName,
      tournamentDate: t.tournamentDate?.toISOString() ?? null,
      totalGames: t.totalGames,
      wins: t.wins,
      draws: t.draws,
      losses: t.losses,
    })),
    highlights: highlights.map((h) => ({
      id: h.id,
      type: h.type,
      payload: h.payload,
      createdAt: h.createdAt.toISOString(),
    })),
    badges: badges.map((b) => ({
      id: b.id,
      type: b.type,
      payload: b.payload,
      awardedAt: b.awardedAt.toISOString(),
    })),
    disputes: disputes.map((d) => ({
      id: d.id,
      status: d.status,
      reason: d.reason,
      createdAt: d.createdAt.toISOString(),
      raisedAs: d.raisedByPlayerId ? ("player" as const) : ("teamOfficial" as const),
      side: d.raisedBySide ?? null,
    })),
    emails: reminderRows.map((r) => ({
      kind: r.kind,
      sentAt: r.sentAt.toISOString(),
    })),
  };

  return { payload, signature: signPayload(payload) };
}
