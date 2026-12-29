import type { Metadata } from "next";
import { resolvePublicEvent } from "@/lib/public/resolve-event";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { isAdminTier } from "@/lib/auth-helpers";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getEventMeta } from "@/lib/metadata/tournament-meta";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ eventSlug: string }>;
}): Promise<Metadata> {
  const { eventSlug } = await params;
  const event = await getEventMeta(eventSlug);
  if (!event) return {};
  return { title: buildPageTitle({ contexts: [event.name] }) };
}

export default async function PublicEventLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ eventSlug: string }>;
}) {
  const { eventSlug } = await params;
  const event = await resolvePublicEvent(eventSlug);
  const tc = await getTranslations("common");
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const isOwner = !!session?.user?.id && session.user.id === event.createdById;
  const isAdmin = isAdminTier(role ?? "");
  const editHref = isAdmin || isOwner ? `/events/${event.id}/edit` : null;

  return (
    <div className="bg">
      {editHref && (
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            padding: "12px 32px 0",
          }}
        >
          <a
            href={editHref}
            className="bg-btn ghost sm"
            style={{ textDecoration: "none" }}
          >
            {tc("edit")}
          </a>
        </div>
      )}
      {children}
      <footer
        style={{
          borderTop: "1px solid var(--bg-rule)",
          padding: "16px 32px",
          textAlign: "center",
          fontSize: 12,
          color: "var(--bg-muted)",
          fontFamily: "var(--bg-mono)",
          letterSpacing: ".04em",
        }}
      >
        {tc("poweredBy")}
        {" · "}
        <a
          href="/help"
          style={{ color: "var(--bg-muted)", textDecoration: "underline" }}
        >
          {tc("help")}
        </a>
      </footer>
    </div>
  );
}
