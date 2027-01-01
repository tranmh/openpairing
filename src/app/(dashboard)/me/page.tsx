import { WHOLE_STATUS_SELECT } from "@/lib/main-tournament/where";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { ON_REAL_TOURNAMENT } from "@/lib/test-copy";
import { getTranslations } from "next-intl/server";
import { StatusBar } from "@/components/board-grid/status-bar";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { foldMyStages, partitionMyTournamentRows, summarizeMyTournaments } from "@/lib/profile/my-tournaments";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("me") }) };
}

type TStrings = Awaited<ReturnType<typeof getTranslations>>;

function initials(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  if (!n) return "?";
  const parts = n.split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
}

export default async function MePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?next=/me");

  const t = await getTranslations("me");
  const tCommon = await getTranslations("common");
  // "Moved to {name}" — the reason the move writes on the withdrawn row.
  const tApi = await getTranslations("tournamentApi");

  // All Player rows linked to this User across every tournament.
  const rows = await db.player.findMany({
    where: { userId: session.user.id, ...ON_REAL_TOURNAMENT },
    include: {
      tournament: {
        select: {
          id: true,
          name: true,
          publicSlug: true,
          status: true,
          dateFrom: true,
          eventId: true,
          ...WHOLE_STATUS_SELECT,
          followUpOf: { select: { main: { select: { id: true, name: true, status: true, ...WHOLE_STATUS_SELECT } } } },
        },
      },
    },
    orderBy: [{ tournament: { dateFrom: "desc" } }, { createdAt: "desc" }],
  });
  const players = foldMyStages(rows, (p) => derivePlayerProfileKey(p) ?? p.name);

  // Group Player rows by player identity (derived profile key).
  type Group = {
    key: string;
    name: string;
    profileKey: string | null;
    fideId: string | null;
    rows: typeof players;
  };
  const groups = new Map<string, Group>();
  for (const p of players) {
    const profileKey = derivePlayerProfileKey({
      fideId: p.fideId,
      pkz: p.pkz,
      dwzIndex: p.dwzIndex,
      nationalId: p.nationalId,
      email: p.email,
    });
    const groupKey = profileKey ?? `name:${p.name}|birth:${p.birthDate?.toISOString() ?? "?"}`;
    const existing = groups.get(groupKey);
    if (existing) {
      existing.rows.push(p);
    } else {
      groups.set(groupKey, {
        key: groupKey,
        name: p.name,
        profileKey,
        fideId: p.fideId,
        rows: [p],
      });
    }
  }

  // Claimed PlayerProfiles owned by this User (for the public-profile cross-link).
  const claimedProfiles = await db.playerProfile.findMany({
    where: { claimedByUserId: session.user.id },
    select: { id: true, profileKey: true, publicSlug: true, displayName: true },
  });
  const claimedByKey = new Map(claimedProfiles.map((p) => [p.profileKey, p]));

  const isMulti = groups.size >= 2;

  // A player moved within an event (A's withdrawn row + B's row) counts
  // once; A's row is listed with the past tournaments, marked "moved to B".
  const { totalTournaments, activeTournamentsCount, movedTo } = summarizeMyTournaments(players);

  const displayName = session.user.name ?? session.user.email ?? "";

  return (
    <div className="bg">
      <div
        style={{
          padding: "28px 32px",
          display: "flex",
          alignItems: "baseline",
          gap: 18,
          borderBottom: "1px solid var(--bg-rule)",
          background: "var(--bg-bg)",
          flexWrap: "wrap",
        }}
      >
        <div
          className="bg-avatar lg"
          style={{ width: 54, height: 54, fontSize: "1.25rem" }}
          aria-hidden="true"
        >
          {initials(displayName)}
        </div>
        <div>
          <h1 className="bg-h1" style={{ fontSize: "1.875rem" }}>
            {displayName}
          </h1>
          <div
            style={{
              color: "var(--bg-muted)",
              fontSize: "0.8125rem",
              marginTop: 4,
              display: "flex",
              alignItems: "center",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            {session.user.email}
          </div>
        </div>
        <span style={{ flex: 1 }} />
        <Link href="/account/profile" className="bg-btn ghost">
          {t("manageProfiles")}
        </Link>
      </div>

      <div
        style={{
          padding: "0",
          display: "grid",
          gridTemplateColumns: "repeat(3,1fr)",
          background: "var(--bg-surface)",
          borderBottom: "1px solid var(--bg-rule)",
        }}
      >
        {[
          [t("statTournaments"), String(totalTournaments)],
          [t("statActiveTournaments"), String(activeTournamentsCount)],
          [t("statPlayersInCare"), String(groups.size)],
        ].map(([k, v], i) => (
          <div
            key={k}
            style={{
              padding: "18px 24px",
              borderRight: i < 2 ? "1px solid var(--bg-rule)" : "0",
            }}
          >
            <div
              style={{
                fontSize: "0.625rem",
                color: "var(--bg-muted)",
                letterSpacing: ".14em",
                textTransform: "uppercase",
                marginBottom: 6,
              }}
            >
              {k}
            </div>
            <div style={{ fontSize: "1.75rem", fontWeight: 600 }}>{v}</div>
          </div>
        ))}
      </div>

      <div style={{ padding: "24px 32px" }}>
        {groups.size === 0 && (
          <div className="bg-form-card" style={{ textAlign: "center" }}>
            <p style={{ color: "var(--bg-muted)", margin: "8px 0 12px" }}>
              {t("noTournamentsYet")}
            </p>
            <Link href="/" className="bg-btn link">
              {t("findTournaments")}
            </Link>
          </div>
        )}

        {!isMulti && groups.size === 1 && (
          <>
            <h2 className="bg-h2" style={{ marginBottom: 14 }}>
              {t("yourTournaments")}
            </h2>
            <PlayerCard
              group={Array.from(groups.values())[0]}
              claimedByKey={claimedByKey}
              movedTo={movedTo}
              tCommon={tCommon}
              tApi={tApi}
              t={t}
            />
          </>
        )}

        {isMulti && (
          <section>
            <h2 className="bg-h2" style={{ marginBottom: 14 }}>
              {t("playersInCare", { count: groups.size })}
            </h2>
            <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 14 }}>
              {Array.from(groups.values()).map((g) => (
                <PlayerCard
                  key={g.key}
                  group={g}
                  claimedByKey={claimedByKey}
                  movedTo={movedTo}
                  tCommon={tCommon}
                  tApi={tApi}
                  t={t}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

interface GroupArg {
  group: {
    name: string;
    profileKey: string | null;
    fideId: string | null;
    rows: Array<{
      id: string;
      tournament: {
        id: string;
        name: string;
        publicSlug: string | null;
        status: string;
        dateFrom: Date | null;
      };
    }>;
  };
  claimedByKey: Map<string, { publicSlug: string | null; profileKey: string }>;
  /** Moved-out row id → the tournament the person moved to. */
  movedTo: ReadonlyMap<string, string>;
  tCommon: TStrings;
  tApi: TStrings;
  t: TStrings;
}

function PlayerCard({ group, claimedByKey, movedTo, tCommon, tApi, t }: GroupArg) {
  const claimed = group.profileKey ? claimedByKey.get(group.profileKey) : null;
  const { active, past } = partitionMyTournamentRows(group.rows, movedTo);

  return (
    <div className="bg-form-card">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 14,
          flexWrap: "wrap",
        }}
      >
        <h3 style={{ fontSize: "1rem", fontWeight: 600, margin: 0 }}>{group.name}</h3>
        {group.fideId && <span className="bg-tag muted">FIDE {group.fideId}</span>}
      </div>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          marginBottom: 12,
        }}
      >
        {claimed && (
          <Link
            href={`/public/players/${claimed.publicSlug ?? claimed.profileKey}`}
            className="bg-btn link"
          >
            {t("viewPublicProfile")}
          </Link>
        )}
        {/* Per-card entry point to /account/profile, where the claim +
            split-off UI lives. */}
        <Link href="/account/profile" className="bg-btn link">
          {t("manageOrSplit")}
        </Link>
      </div>

      {active.length > 0 && (
        <div style={{ marginBottom: past.length > 0 ? 14 : 0 }}>
          <h2 className="bg-h3" style={{ marginBottom: 10 }}>
            {t("activeTournaments")}
          </h2>
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {active.map((p) => (
              <li key={p.id} className="bg-stat-row">
                <span className="k" style={{ fontWeight: 500, color: "var(--bg-ink)" }}>
                  {p.tournament.name}
                </span>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <StatusBar
                    status={
                      p.tournament.status === "IN_PROGRESS"
                        ? "IN_PROGRESS"
                        : p.tournament.status === "SETUP"
                        ? "SETUP"
                        : "COMPLETED"
                    }
                  />
                  <Link
                    href={`/public/tournaments/${p.tournament.publicSlug ?? p.tournament.id}/portal`}
                    className="bg-btn sm"
                  >
                    {tCommon("openPortal")}
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {past.length > 0 && (
        <details>
          <summary
            style={{
              cursor: "pointer",
              fontSize: "0.6875rem",
              color: "var(--bg-muted)",
              letterSpacing: ".14em",
              textTransform: "uppercase",
              padding: "6px 0",
            }}
          >
            {t("pastTournaments", { count: past.length })}
          </summary>
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {past.map((p) => (
              <li key={p.id} className="bg-stat-row">
                <span className="k" style={{ color: "var(--bg-ink2)" }}>
                  {p.tournament.name}
                  {movedTo.has(p.id) && (
                    <span style={{ color: "var(--bg-muted)", fontSize: "0.75rem", marginLeft: 8 }}>
                      {tApi("playerMovedReason", { name: movedTo.get(p.id) ?? "" })}
                    </span>
                  )}
                </span>
                <Link
                  href={`/public/tournaments/${p.tournament.publicSlug ?? p.tournament.id}/crosstable`}
                  className="bg-btn link"
                >
                  {t("crosstable")}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
