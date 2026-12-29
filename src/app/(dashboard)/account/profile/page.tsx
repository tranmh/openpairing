import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { ON_REAL_TOURNAMENT } from "@/lib/test-copy";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/board-grid/page-header";
import { ProfileForm, type ProfileInitial } from "@/components/account/profile-form";
import { AliasesManager } from "@/components/account/aliases-manager";
import { PlayerProfilesTab, type ClaimedPlayerProfile } from "@/components/account/player-profiles-tab";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("profile") }) };
}

export default async function AccountProfilePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?next=/account/profile");

  const [user, aliases, playerProfiles, pendingErasures, linkedPlayers] = await Promise.all([
    db.user.findUnique({
      where: { id: session.user.id },
      select: {
        name: true,
        publicSlug: true,
        profileEnabled: true,
        arbiterTitle: true,
        arbiterFederation: true,
        bio: true,
        avatarUrl: true,
        bannerUrl: true,
        accentColor: true,
        socialLinks: true,
      },
    }),
    db.arbiterAlias.findMany({
      where: { userId: session.user.id },
      select: { id: true, normalizedName: true, rawNames: true },
      orderBy: { normalizedName: "asc" },
    }),
    db.playerProfile.findMany({
      where: { claimedByUserId: session.user.id },
      select: {
        id: true,
        profileKey: true,
        publicSlug: true,
        displayName: true,
        consent: true,
      },
      orderBy: { claimedAt: "desc" },
    }),
    db.profileErasureRequest.findMany({
      where: {
        profile: { claimedByUserId: session.user.id },
        executedAt: null,
        cancelledAt: null,
      },
      select: { profileId: true, executeAt: true },
    }),
    // Player rows linked to this user via `userId` — these are typically
    // created when a parent/trainer registers a child for a tournament
    // through their own session. They sit unsurfaced until the user
    // claims a PlayerProfile via the public claim flow.
    db.player.findMany({
      where: { userId: session.user.id, ...ON_REAL_TOURNAMENT },
      select: {
        id: true,
        name: true,
        fideId: true,
        pkz: true,
        dwzIndex: true,
        nationalId: true,
        email: true,
        birthDate: true,
        tournament: {
          select: { id: true, name: true, publicSlug: true },
        },
      },
    }),
  ]);

  if (!user) redirect("/login?next=/account/profile");

  const t = await getTranslations("arbiterProfile.settings");
  const tPlayerProfile = await getTranslations("playerProfile");
  const tAuth = await getTranslations("auth");
  const tApiTokens = await getTranslations("apiTokens");

  // Identify "unclaimed but linked" Player rows: those whose derived
  // PlayerProfile key does NOT match any profile the user already claimed.
  const claimedKeys = new Set(playerProfiles.map((p) => p.profileKey));
  const unclaimedGroups = new Map<
    string,
    {
      key: string;
      name: string;
      tournaments: { id: string; name: string; publicSlug: string | null }[];
    }
  >();
  for (const p of linkedPlayers) {
    const derived = derivePlayerProfileKey({
      fideId: p.fideId,
      pkz: p.pkz,
      dwzIndex: p.dwzIndex,
      nationalId: p.nationalId,
      email: p.email,
    });
    const groupKey =
      derived ?? `local:${p.name}|${p.birthDate?.toISOString() ?? "?"}`;
    if (derived && claimedKeys.has(derived)) continue; // already claimed
    const existing = unclaimedGroups.get(groupKey);
    if (existing) {
      existing.tournaments.push(p.tournament);
    } else {
      unclaimedGroups.set(groupKey, {
        key: groupKey,
        name: p.name,
        tournaments: [p.tournament],
      });
    }
  }
  const unclaimedLinkedPlayers = Array.from(unclaimedGroups.values());

  const initial: ProfileInitial = {
    name: user.name,
    publicSlug: user.publicSlug,
    profileEnabled: user.profileEnabled,
    arbiterTitle: user.arbiterTitle,
    arbiterFederation: user.arbiterFederation,
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    bannerUrl: user.bannerUrl,
    accentColor: user.accentColor,
    socialLinks: (user.socialLinks ?? null) as ProfileInitial["socialLinks"],
  };

  const claimedAliasCount = aliases.length;
  const claimedProfileCount = playerProfiles.length;

  return (
    <div className="bg">
      <PageHeader
        title={t("pageTitle")}
        subtitle={t("visibilityHint")}
        actions={
          <>
            <Link href="/account/change-password" className="bg-btn ghost">
              {tAuth("changePasswordTitle")}
            </Link>
            <Link href="/account/tokens" className="bg-btn ghost">
              {tApiTokens("manageLink")}
            </Link>
          </>
        }
      />
      <div className="bg-2col">
        <main className="main">
          <ProfileForm initial={initial} />
          <AliasesManager initialClaimed={aliases} />
          <PlayerProfilesTab
            profiles={playerProfiles.map((p): ClaimedPlayerProfile => {
              const erasure = pendingErasures.find((e) => e.profileId === p.id);
              return {
                id: p.id,
                profileKey: p.profileKey,
                publicSlug: p.publicSlug,
                displayName: p.displayName,
                consent: p.consent,
                pendingErasureExecuteAt: erasure
                  ? erasure.executeAt.toISOString()
                  : null,
              };
            })}
          />
          <div className="bg-form-card">
            <h4>{tPlayerProfile("unclaimedLinkedPlayers")}</h4>
            <p
              style={{
                color: "var(--bg-muted)",
                fontSize: 13,
                margin: "0 0 12px",
              }}
            >
              {tPlayerProfile("unclaimedLinkedPlayersHint")}
            </p>
            {unclaimedLinkedPlayers.length === 0 ? (
              <p style={{ color: "var(--bg-muted)", fontSize: 13, margin: 0 }}>
                {tPlayerProfile("unclaimedNone")}
              </p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {unclaimedLinkedPlayers.map((g) => (
                  <li key={g.key} className="bg-stat-row">
                    <div>
                      <div style={{ fontWeight: 500 }}>{g.name}</div>
                      <div
                        style={{
                          fontFamily: "var(--bg-mono)",
                          fontSize: 11,
                          color: "var(--bg-muted)",
                          marginTop: 2,
                        }}
                      >
                        {g.tournaments.map((tt) => tt.name).join(" · ")}
                      </div>
                    </div>
                    <Link
                      href={`/public/profile/claim?key=${encodeURIComponent(g.key)}`}
                      className="bg-btn sm"
                    >
                      {tPlayerProfile("claimThisPlayer")}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </main>
        <aside className="side">
          <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>
            {t("pageTitle")}
          </h3>
          <div style={{ marginBottom: 18 }}>
            <div className="bg-stat-row">
              <span className="k">{t("visibilityHeading")}</span>
              <span className="v">
                <span
                  className={`bg-tag ${user.profileEnabled ? "ok" : "muted"}`}
                >
                  {user.profileEnabled ? "ON" : "OFF"}
                </span>
              </span>
            </div>
            <div className="bg-stat-row">
              <span className="k">{t("slugHeading")}</span>
              <span className="v" style={{ fontFamily: "var(--bg-mono)", fontSize: 12 }}>
                {user.publicSlug ?? "—"}
              </span>
            </div>
            <div className="bg-stat-row">
              <span className="k">{t("aliasesHeading")}</span>
              <span className="v">{claimedAliasCount}</span>
            </div>
            <div className="bg-stat-row">
              <span className="k">{tPlayerProfile("playerProfileSection")}</span>
              <span className="v">{claimedProfileCount}</span>
            </div>
          </div>
          {user.publicSlug && user.profileEnabled && (
            <Link
              href={`/public/arbiters/${user.publicSlug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-btn acc"
              style={{ width: "100%" }}
            >
              {t("viewProfile")}
            </Link>
          )}
        </aside>
      </div>
    </div>
  );
}
