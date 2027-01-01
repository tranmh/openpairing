import { loadStageLinks } from "@/lib/follow-up/links";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import type { Tournament } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { checkInviteAccess } from "@/lib/invite-token";
import { requiredFields } from "@/lib/registration/requirements";
import { countEntrants, mayChangeRegistration, registrationState, type RegistrationState } from "@/lib/registration/state";
import { isTeamTournament } from "@/lib/tournament-types";
import { FeeList } from "@/components/fees/fee-text";
import { feeSettings } from "@/lib/fees/tiers";
import { RegisterClient } from "./register-client";

/** Why there is no form: `registration.*`. */
const HINT = {
  started: "startedHint",
  stage: "stageStartedHint",
  closed: "registrationNotOpen",
  deadline: "deadlinePassedDescription",
  full: "fullHint",
  invite: "inviteRequiredDescription",
} as const satisfies Record<Exclude<RegistrationState, "open" | "finished"> | "invite", string>;

/**
 * The self-registration on the tournament's own page and on `/register`
 * (docs/plans/self-registration-v2.md): the form itself, or one line saying
 * why there is none. A visitor's own entries stay visible either way.
 */
export async function RegistrationSection({ tournament: row, invite }: { tournament: Tournament; invite?: string }) {
  // In several stages: over once a further stage has begun, whichever stage the page shows.
  const stages = await loadStageLinks(row.id);
  const tournament = { ...row, stageLock: stages.some((s) => s.depth > 0 && s.started) };
  if (stages.length > 0 && (stages.every((s) => s.status === "COMPLETED") || (row.id !== stages[0].id && !tournament.stageLock))) return null;
  const entrants = await countEntrants(db, tournament);
  // Places that come up go to the waiting list first: while somebody waits, a new entry waits too.
  const waiting = tournament.registrationMaxPlayers === null ? 0 : await db.registration.count({ where: { tournamentId: tournament.id, status: "WAITLISTED" } });
  const counted = registrationState(tournament, entrants);
  const state = counted === "open" && waiting > 0 ? "full" : counted;
  const waitlist = state === "full";
  if (state === "finished") return null;
  const [t, format] = await Promise.all([getTranslations("registration"), getFormat()]);
  const reason = state !== "open" && !waitlist ? state : checkInviteAccess(tournament, invite).allowed ? null : "invite";
  const slugOrId = tournament.publicSlug || tournament.id;
  const back = `/public/tournaments/${slugOrId}${tournament.isInviteOnly && invite ? `?invite=${encodeURIComponent(invite)}` : ""}`;
  const fees = feeSettings(tournament);
  const facts = [
    tournament.registrationDeadline ? t("openUntil", { date: format.dateTime(tournament.registrationDeadline) }) : null,
    tournament.registrationMaxPlayers != null && !waitlist ? t("placesLeft", { count: tournament.registrationMaxPlayers - entrants }) : null,
  ].filter(Boolean);
  return (
    <section id="registration" data-testid="registration-section" style={{ maxWidth: 620, margin: "0 0 28px", display: "flex", flexDirection: "column", gap: 14 }}>
      {reason ? (
        <p className="bg-panel" data-testid="registration-hint" style={{ margin: 0, padding: "10px 14px", fontSize: "0.8125rem", color: "var(--bg-muted)" }}>
          {t(HINT[reason])}
        </p>
      ) : (
        <div>
          <h2 className="bg-h2" style={{ margin: 0 }}>
            {t("registerFor")} {tournament.name}
          </h2>
          <p style={{ margin: "6px 0 0", fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{facts.join(" · ") || t("fillDetails")}</p>
          {waitlist && (
            <p className="bg-panel" data-testid="waitlist-hint" style={{ margin: "10px 0 0", padding: "10px 14px", fontSize: "0.8125rem" }}>
              {t("waitlistHint", { count: waiting })}
            </p>
          )}
          <div style={{ marginTop: 10 }}>
            <FeeList fees={fees} currency={tournament.prizeCurrency} />
          </div>
        </div>
      )}
      <RegisterClient
        slugOrId={slugOrId}
        loginHref={`/login?next=${encodeURIComponent(back)}`}
        open={!reason}
        canChange={mayChangeRegistration(tournament)}
        beforeStart={tournament.status === "SETUP"}
        waitlist={waitlist}
        fees={fees}
        currency={tournament.prizeCurrency}
        required={requiredFields(tournament.registrationRequiredFields)}
        inviteToken={tournament.isInviteOnly ? invite : undefined}
        teamRegistrationEnabled={isTeamTournament(tournament.type) && tournament.allowTeamRegistration}
        schoolTournament={tournament.isSchoolTournament}
        consentInfo={{ privacyVersion: tournament.privacyVersion, rulesVersion: tournament.rulesVersion, rulesText: tournament.rulesText, rulesUrl: tournament.rulesUrl }}
      />
    </section>
  );
}
