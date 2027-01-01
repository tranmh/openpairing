import { getFormatter, getTranslations } from "next-intl/server";
import type { ClubEvent } from "@/lib/club-rating/club-events";

/** "3 Jan 2027 – 5 Jan 2027 · Blitz · Swiss · members only": a club tournament's facts in one line. */
export async function EventFacts({ event, players }: { event: Pick<ClubEvent, "from" | "to" | "timeControlType" | "type" | "isMatch" | "visibility" | "countsForRating">; players?: number }) {
  const format = await getFormatter();
  const t = await getTranslations("clubRating");
  const tm = await getTranslations("timeControlType");
  const tt = await getTranslations("tournamentType");
  const tl = await getTranslations("landing");
  const date = (d: string) => format.dateTime(new Date(`${d}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });
  const days = [...new Set([event.from, event.to].filter((d) => d !== null))].map(date).join(" – ");
  return (
    <span className="text-sm text-muted-foreground">
      {[
        days,
        tm(event.timeControlType),
        tt(event.isMatch ? "MATCH" : event.type),
        players === undefined ? null : tl("playerCount", { count: players }),
        event.countsForRating ? t("counts") : null,
        event.visibility === "DRAFT" ? t("membersOnly") : null,
      ]
        .filter(Boolean)
        .join(" · ")}
    </span>
  );
}
