import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { StatusBar } from "@/components/board-grid/status-bar";
import { loadLiveTournamentIds } from "@/lib/public/load-live";
import type { ResolvedPublicEvent } from "@/lib/public/resolve-event";

type EventTournament = ResolvedPublicEvent["tournaments"][number];

const PANEL_TONE: Record<EventTournament["status"], "live" | "warn" | "done"> = {
  SETUP: "warn",
  IN_PROGRESS: "live",
  COMPLETED: "done",
};

export async function EventHub({
  event,
  participantCount,
}: {
  event: ResolvedPublicEvent;
  /** `countEventParticipants`: a player moved within the event counts once. */
  participantCount: number;
}) {
  const t = await getTranslations("event");
  const tType = await getTranslations("tournamentType");
  const tLanding = await getTranslations("landing");
  const format = await getFormat();

  const dateRange = format.dayRange(event.dateFrom, event.dateTo);
  const totalPlayers = participantCount;
  const liveIds = await loadLiveTournamentIds(
    event.tournaments.filter((trn) => trn.status === "IN_PROGRESS").map((trn) => trn.id),
  );
  const sectionCount = event.tournaments.length;

  return (
    <article>
      {/* Gradient hero band */}
      <div
        style={{
          background: "linear-gradient(135deg, var(--bg-dark), var(--bg-accent))",
          color: "var(--bg-inv)",
          padding: "36px 32px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          borderBottom: "5px solid var(--bg-accent)",
          minHeight: 200,
        }}
      >
        {event.organizer && (
          <div
            style={{
              fontSize: "0.6875rem",
              letterSpacing: ".16em",
              textTransform: "uppercase",
              color: "var(--bg-soft-on-dark)",
            }}
          >
            {event.organizer}
          </div>
        )}
        <h1
          style={{
            fontSize: "2.625rem",
            margin: "6px 0 0",
            letterSpacing: "-.025em",
            lineHeight: 1.05,
            fontWeight: 600,
          }}
        >
          {event.name}
        </h1>
        <div className="bg-meta dark" style={{ marginTop: 14 }}>
          {event.location && (
            <div>
              <span className="l">{t("fields.location")}</span>
              {event.location}
            </div>
          )}
          {dateRange && (
            <div>
              <span className="l">{t("fields.dateFrom")}</span>
              {dateRange}
            </div>
          )}
          <div>
            <span className="l">{t("public.sectionsLabel")}</span>
            {t("public.sectionsSummary", {
              sections: sectionCount,
              players: totalPlayers,
            })}
          </div>
          {event.website && (
            <div>
              <span className="l">{t("public.website")}</span>
              <a
                href={event.website}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "var(--bg-inv)", textDecoration: "underline" }}
              >
                {event.website.replace(/^https?:\/\//, "")}
              </a>
            </div>
          )}
          {event.email && (
            <div>
              <span className="l">{t("fields.email")}</span>
              <a
                href={`mailto:${event.email}`}
                style={{ color: "var(--bg-inv)", textDecoration: "underline" }}
              >
                {event.email}
              </a>
            </div>
          )}
        </div>
      </div>

      <div style={{ padding: "24px 32px" }}>
        {event.description && (
          <p
            style={{
              color: "var(--bg-ink2)",
              lineHeight: 1.6,
              maxWidth: 760,
              marginBottom: 24,
              whiteSpace: "pre-line",
            }}
          >
            {event.description}
          </p>
        )}

        <section aria-labelledby="event-sections-heading">
          <h2
            id="event-sections-heading"
            className="bg-h2"
            style={{ marginBottom: 14 }}
          >
            {t("public.sectionsHeading")}{" "}
            <span className="count">
              {t("public.sections", { count: sectionCount })}
            </span>
          </h2>
          {sectionCount === 0 ? (
            <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem" }}>
              {t("public.empty")}
            </p>
          ) : (
            <ul
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
                gap: 14,
                listStyle: "none",
                padding: 0,
                margin: 0,
              }}
              role="list"
            >
              {event.tournaments.map((trn) => {
                const slugOrId = trn.publicSlug ?? trn.id;
                const trnDateRange = format.dayRange(trn.dateFrom, trn.dateTo);
                const tone = PANEL_TONE[trn.status];
                const typeLabel = tType(trn.isMatch ? "MATCH" : (trn.type as "SWISS"));
                const roundsLabel =
                  trn.rounds > 0
                    ? tLanding("rounds", { count: trn.rounds })
                    : null;
                const kicker = [typeLabel, roundsLabel]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <li key={trn.id}>
                    <Link
                      href={`/public/tournaments/${slugOrId}`}
                      className={`bg-panel ${tone}`}
                      aria-label={t("public.openSection", { name: trn.name })}
                      style={{
                        display: "block",
                        textDecoration: "none",
                        color: "inherit",
                        height: "100%",
                      }}
                    >
                      <div className="bg-panel-pad">
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            marginBottom: 10,
                            gap: 8,
                          }}
                        >
                          <span
                            style={{
                              fontSize: "0.625rem",
                              letterSpacing: ".14em",
                              textTransform: "uppercase",
                              color: "var(--bg-accent)",
                            }}
                          >
                            {kicker}
                          </span>
                          <StatusBar status={trn.status} live={liveIds.has(trn.id)} />
                        </div>
                        <h3
                          style={{
                            margin: "0 0 4px",
                            fontSize: "1.125rem",
                            fontWeight: 600,
                            letterSpacing: "-.01em",
                          }}
                        >
                          {trn.name}
                        </h3>
                        <div
                          style={{
                            color: "var(--bg-muted)",
                            fontSize: "0.8125rem",
                            marginBottom: 14,
                          }}
                        >
                          {trn.location ?? ""}
                        </div>
                        <div
                          style={{
                            fontSize: "0.6875rem",
                            color: "var(--bg-ink2)",
                            display: "flex",
                            justifyContent: "space-between",
                            marginBottom: 14,
                            gap: 8,
                            flexWrap: "wrap",
                          }}
                        >
                          <span>
                            {tLanding("playerCount", {
                              count: trn._count.players,
                            })}
                          </span>
                          {trnDateRange && <span>{trnDateRange}</span>}
                        </div>
                        {trn.registrationOpen && trn.status === "SETUP" && (
                          <span className="bg-tag ok" style={{ marginBottom: 12 }}>
                            {tLanding("registrationOpen")}
                          </span>
                        )}
                        <span
                          className="bg-btn acc sm"
                          style={{
                            width: "100%",
                            justifyContent: "center",
                            marginTop: 4,
                          }}
                        >
                          {t("public.openSectionCta")} →
                        </span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </article>
  );
}
