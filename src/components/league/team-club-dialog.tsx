"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { clubTeamDisplayName, MAX_CLUB_TEAM_NUMBER, romanNumeral } from "@/lib/league/clubs";
import { teamClubFormSchema, type TeamClubFormInput, type TeamClubValues } from "@/lib/validations/league";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { saveTeamClub, searchClubs, type ClubOption } from "./league-api";

export interface TeamClubValue {
  id: string;
  name: string;
  leagueClubId?: string | null;
  clubTeamNumber?: number | null;
  /** Final review B3: the team delegated to its club's admins. */
  clubAdminsDelegated?: boolean;
  leagueClub?: ClubOption | null;
  /** League WTO port, phase 2: a joint team's second club (SVW WTO § 7). */
  secondLeagueClubId?: string | null;
  secondLeagueClub?: ClubOption | null;
}

/** The club column's text: "Club II", "Club II / Other" for a joint team (§ 7 (2): a double name), or "—" without a club. */
export function teamClubLabel(team: Pick<TeamClubValue, "leagueClub" | "clubTeamNumber" | "secondLeagueClub">): string {
  if (!team.leagueClub) return "—";
  const main = clubTeamDisplayName(team.leagueClub, team.clubTeamNumber);
  return team.secondLeagueClub ? `${main} / ${team.secondLeagueClub.shortName || team.secondLeagueClub.name}` : main;
}

/**
 * The club a team plays for and its number in it (team leagues, Phase 2):
 * a searchable club list (the directory is paginated: the first page of the
 * matches), the number I … XXX, "no club", and the explicit delegation of
 * the team to the club's admins (final review B3: off unless ticked), and a
 * joint team's second club (league WTO port, phase 2; SVW WTO § 7: the list
 * and the number stay the main club's). The server refuses a number the club
 * already fields in the season (409, its message shown as a toast); a joint
 * team in a division that does not allow one is an explained block.
 */
export function TeamClubDialog({
  tournamentId,
  team,
  onClose,
  onSaved,
}: {
  tournamentId: string;
  team: TeamClubValue | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={team !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="team-club-dialog">
        {/* Keyed by the team: each opening starts from that team's club. */}
        {team && <TeamClubBody key={team.id} tournamentId={tournamentId} team={team} onClose={onClose} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function TeamClubBody({
  tournamentId,
  team,
  onClose,
  onSaved,
}: {
  tournamentId: string;
  team: TeamClubValue;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("league");
  const tc = useTranslations("common");
  // The clubs to choose from are the ones created in the app.
  const tClubs = useTranslations("clubs");
  const ids = useId();
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<ClubOption[]>([]);
  const [total, setTotal] = useState(0);
  // The club picked in the select (at first the team's own): it stays an
  // option after a new search that does not list it, so the select keeps
  // showing what Save will send (review finding 14).
  const [picked, setPicked] = useState<ClubOption | null>(team.leagueClub ?? null);
  const [pickedSecond, setPickedSecond] = useState<ClubOption | null>(team.secondLeagueClub ?? null);
  const blocked = useBlockedAction();
  const {
    register,
    handleSubmit,
    control,
    formState: { isSubmitting },
  } = useForm<TeamClubFormInput, unknown, TeamClubValues>({
    resolver: zodResolver(teamClubFormSchema),
    defaultValues: {
      leagueClubId: team.leagueClubId ?? "",
      clubTeamNumber: team.clubTeamNumber ? String(team.clubTeamNumber) : "",
      clubAdminsDelegated: team.clubAdminsDelegated === true,
      secondLeagueClubId: team.secondLeagueClubId ?? "",
    },
  });
  const clubId = useWatch({ control, name: "leagueClubId" });
  const secondId = useWatch({ control, name: "secondLeagueClubId" });

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchClubs(query).then((r) => {
        if (cancelled || !r.ok) return;
        setOptions(r.data.clubs);
        setTotal(r.data.total);
      });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const shown = picked && picked.id === clubId && !options.some((o) => o.id === picked.id) ? [picked, ...options] : options;
  const shownSecond = (
    pickedSecond && pickedSecond.id === secondId && !options.some((o) => o.id === pickedSecond.id) ? [pickedSecond, ...options] : options
  ).filter((c) => c.id !== clubId);

  async function onSubmit(values: TeamClubValues) {
    await blocked.run((acks) => saveTeamClub(tournamentId, team.id, values, acks), {
      onSuccess: () => {
        toast.success(t("teamClub.saved"));
        onSaved();
        onClose();
      },
      onError: (r) => toast.error(r.error || t("teamClub.saveFailed")),
    });
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <DialogHeader>
        <DialogTitle>{t("teamClub.title", { team: team.name })}</DialogTitle>
        <DialogDescription>{t("teamClub.description")}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3 text-sm">
        <label className="block" htmlFor={`${ids}-search`}>
          {t("teamClub.search")}
          <input id={`${ids}-search`} className="bg-input" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <label className="block" htmlFor={`${ids}-club`}>
          {t("teamClub.club")}
          <select
            id={`${ids}-club`}
            className="bg-input"
            data-testid="team-club-select"
            {...register("leagueClubId", {
              onChange: (e) => setPicked(shown.find((c) => c.id === e.target.value) ?? null),
            })}
          >
            <option value="">{t("teamClub.noClub")}</option>
            {shown.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.zps ? ` (${c.zps})` : ""} – {tClubs("badgeGroup")}
              </option>
            ))}
          </select>
          {total > options.length && (
            <small className="text-muted-foreground">{t("teamClub.moreMatches", { shown: options.length, total })}</small>
          )}
        </label>
        {/* A new tab: the dialog's choices stay; the new club is found by the search. */}
        <Link href="/league/clubs/new" target="_blank" className="inline-block font-medium underline" data-testid="team-club-new">
          {t("clubs.create")}
        </Link>
        <label className="block" htmlFor={`${ids}-number`}>
          {t("teamClub.number")}
          <select id={`${ids}-number`} className="bg-input" disabled={!clubId} {...register("clubTeamNumber")}>
            <option value="">{t("teamClub.noNumber")}</option>
            {Array.from({ length: MAX_CLUB_TEAM_NUMBER }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {romanNumeral(n)}
              </option>
            ))}
          </select>
          <small className="text-muted-foreground">{t("teamClub.numberHint")}</small>
        </label>
        {clubId && (
          <div className="rounded-md border p-2 text-xs" data-testid="team-club-delegation">
            <label className="flex items-start gap-2" htmlFor={`${ids}-delegate`}>
              <input id={`${ids}-delegate`} type="checkbox" className="mt-0.5" data-testid="team-club-delegate" {...register("clubAdminsDelegated")} />
              <span className="font-medium">{t("teamClub.delegate")}</span>
            </label>
            <p className="mt-1 text-muted-foreground">{t("teamClub.delegateHelp")}</p>
          </div>
        )}
        {clubId && (
          <label className="block" htmlFor={`${ids}-second`}>
            {t("teamClub.secondClub")}
            <select
              id={`${ids}-second`}
              className="bg-input"
              data-testid="team-club-second"
              {...register("secondLeagueClubId", {
                onChange: (e) => setPickedSecond(shownSecond.find((c) => c.id === e.target.value) ?? null),
              })}
            >
              <option value="">{t("teamClub.noSecondClub")}</option>
              {shownSecond.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.zps ? ` (${c.zps})` : ""} – {tClubs("badgeGroup")}
                </option>
              ))}
            </select>
            <small className="text-muted-foreground">{t("teamClub.secondClubHint")}</small>
          </label>
        )}
      </div>
      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={() => void blocked.accept()}
        onCancel={blocked.dismiss}
        onWorkaround={blocked.dismiss}
        actionIds={[]}
      />
      <DialogFooter>
        <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>
          {tc("cancel")}
        </Button>
        <Button type="submit" disabled={isSubmitting} data-testid="team-club-save">
          {isSubmitting ? tc("saving") : tc("save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
