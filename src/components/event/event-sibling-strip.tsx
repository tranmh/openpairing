"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChevronLeft } from "lucide-react";
import { resolveSiblingHref } from "@/lib/event/sibling-href";

export interface EventStripSibling {
  id: string;
  name: string;
  /** Base path of the sibling on this surface (dashboard or public). */
  base: string;
  /** Tab-level sub-paths that exist for the sibling ("" or "/<segment>"). */
  paths: string[];
}

interface EventSiblingStripProps {
  eventName: string;
  /** Event link: edit page for the event owner/admins, public hub otherwise. */
  eventHref: string;
  /** Tooltip for the event link (e.g. "Edit event" / "Back to event"). */
  eventLinkTitle?: string;
  /** All tournaments of the event, including the current one. */
  siblings: EventStripSibling[];
  currentId: string;
  /** Base path(s) of the current tournament (public: slug and id aliases). */
  currentBase: string | string[];
  /** Constrain the inner row to the public page width (max-w-6xl). */
  contained?: boolean;
}

/**
 * Event strip above a grouped tournament's hero: a link to the event plus one
 * pill per tournament of the event. A pill keeps the current tab-level
 * sub-page when the sibling has it (/pairings → sibling /pairings) and falls
 * back to the sibling's overview otherwise. Shared by the public chrome and
 * the dashboard hero.
 */
export function EventSiblingStrip({
  eventName,
  eventHref,
  eventLinkTitle,
  siblings,
  currentId,
  currentBase,
  contained = false,
}: EventSiblingStripProps) {
  const t = useTranslations("publicNav");
  const pathname = usePathname() ?? "";

  return (
    <div
      className="border-b"
      data-testid="event-breadcrumb"
      style={{ background: "var(--bg-bg2)", padding: "10px 32px" }}
    >
      <div className={contained ? "mx-auto max-w-6xl" : undefined}>
        <Link
          href={eventHref}
          title={eventLinkTitle}
          data-testid="event-breadcrumb-link"
          className="inline-flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2"
          style={{
            fontFamily: "var(--bg-mono)",
            fontSize: 11,
            color: "var(--bg-muted)",
            textDecoration: "none",
            letterSpacing: ".04em",
          }}
        >
          <ChevronLeft className="size-3 rtl:rotate-180" aria-hidden="true" />
          {eventName}
        </Link>
        {siblings.length > 1 && (
          <nav
            aria-label={t("siblingSwitcher")}
            className="mt-1 flex gap-1 overflow-x-auto whitespace-nowrap"
            style={{ padding: "6px 2px 4px" }}
          >
            {siblings.map((sib) => {
              const isCurrent = sib.id === currentId;
              const href = resolveSiblingHref({
                pathname,
                currentBase,
                siblingBase: sib.base,
                siblingPaths: sib.paths,
              });
              return (
                <Link
                  key={sib.id}
                  href={href}
                  aria-current={isCurrent ? "page" : undefined}
                  className={`bg-chip shrink-0 ${isCurrent ? "on" : ""}`}
                >
                  {sib.name}
                </Link>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
