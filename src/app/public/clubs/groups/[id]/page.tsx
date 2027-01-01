import { loadJoinState } from "@/lib/clubs/join-requests";
import { JoinClub } from "@/components/clubs/join-club";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { ClubKindBadge } from "@/components/clubs/club-kind-badge";
import { loadGroup } from "@/lib/clubs/groups-query";
import { buildPageTitle } from "@/lib/metadata/page-title";

interface PageProps {
  params: Promise<{ id: string }>;
}

const groupOf = cache(loadGroup);

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const group = await groupOf((await params).id);
  const t = await getTranslations("clubs");
  return { title: buildPageTitle({ page: t("badgeGroup"), contexts: group ? [group.name] : [] }) };
}

/** An OpenPairing group in the public directory; its data and venues for signed-in users on `/league/clubs/[id]`. */
export default async function PublicGroupPage({ params }: PageProps) {
  const group = await groupOf((await params).id);
  if (!group) notFound();
  const session = await auth();
  const t = await getTranslations("clubs");
  const tl = await getTranslations("league");
  const tj = await getTranslations("clubJoin");
  const join = session?.user?.id ? await loadJoinState(group.id, session.user.id) : null;
  return (
    <div style={{ padding: "24px 32px", maxWidth: 1100, margin: "0 auto" }} className="space-y-4">
      <p>
        <Link href="/public/clubs?view=groups">← {t("viewGroups")}</Link>
      </p>
      <h1 className="bg-h1">
        {group.name} <ClubKindBadge kind="group" />
      </h1>
      <p style={{ color: "var(--bg-muted, #666)" }}>{t("groupsHint")}</p>
      <dl className="bg-form-card" style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "6px 24px" }}>
        {group.shortName && (
          <>
            <dt>{tl("clubs.fields.shortName")}</dt>
            <dd>{group.shortName}</dd>
          </>
        )}
        <dt>{t("colCity")}</dt>
        <dd>{group.city ?? "—"}</dd>
        <dt>{t("colMembers")}</dt>
        <dd>{group.memberCount}</dd>
      </dl>
      {join ? (
        <JoinClub clubId={group.id} join={join} />
      ) : (
        <p>
          <Link href={`/login?next=${encodeURIComponent(`/public/clubs/groups/${group.id}`)}`} className="bg-btn">
            {tj("signIn")}
          </Link>
        </p>
      )}
      {session?.user && (
        <p>
          <Link href={`/league/clubs/${group.id}`} className="bg-btn ghost">
            {tl("clubs.details")}
          </Link>
        </p>
      )}
    </div>
  );
}
