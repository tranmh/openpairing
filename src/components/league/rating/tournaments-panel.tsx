"use client";

import { useId, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import type { loadClubTournaments } from "@/lib/club-rating/load";
import { addClubTournament, addMember, assignPlayer, removeClubTournament, setTournamentCounts } from "./rating-api";
import { useClubAction } from "./use-club-action";

export type ClubTournamentItem = Awaited<ReturnType<typeof loadClubTournaments>>[number];
type Option = { id: string; name: string };

/** The club's tournaments: whether they count, and which member every player is. */
export function TournamentsPanel({ clubId, tournaments, addable, members }: { clubId: string; tournaments: ClubTournamentItem[]; addable: Option[]; members: Option[] }) {
  const t = useTranslations("clubRating");
  const { busy, run } = useClubAction();
  const id = useId();
  const [chosen, setChosen] = useState("");
  return (
    <div className="space-y-4">
      <ul className="divide-y text-sm" data-testid="club-tournaments">
        {tournaments.map((x) => (
          <TournamentRow key={x.id} clubId={clubId} tournament={x} members={members} />
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => addClubTournament(clubId, chosen), () => setChosen(""));
        }}
      >
        <label className="bg-field flex-1 basis-60" htmlFor={id}>
          <span className="bg-label">{t("addTournament")}</span>
          <select id={id} className="bg-select" required value={chosen} onChange={(e) => setChosen(e.target.value)}>
            <option value="" />
            {addable.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <small>{t("addTournamentHelp")}</small>
        </label>
        <Button type="submit" variant="outline" disabled={busy || !chosen}>
          {t("addTournament")}
        </Button>
      </form>
    </div>
  );
}

function TournamentRow({ clubId, tournament, members }: { clubId: string; tournament: ClubTournamentItem; members: Option[] }) {
  const t = useTranslations("clubRating");
  const tm = useTranslations("timeControlType");
  const { busy, run } = useClubAction();
  const format = useFormatter();
  const day = tournament.day && format.dateTime(new Date(`${tournament.day}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });
  const matched = tournament.players.filter((p) => p.memberId).length;
  return (
    <li className="space-y-2 py-3" data-testid={`club-tournament-${tournament.id}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-52">
          <div className="font-medium">{tournament.name}</div>
          <div className="text-xs text-muted-foreground">{[day, tm(tournament.mode)].filter(Boolean).join(" · ")}</div>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={tournament.countsForRating} disabled={busy} onChange={(e) => void run(() => setTournamentCounts(clubId, tournament.id, e.target.checked))} />
          {t("counts")}
        </label>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => removeClubTournament(clubId, tournament.id))}>
          {t("remove")}
        </Button>
      </div>
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground">{t("matched", { matched, total: tournament.players.length })}</summary>
        <ul className="mt-2 space-y-1">
          {tournament.players.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 basis-40 truncate">{p.name}</span>
              <select
                className="bg-select"
                style={{ width: "auto" }}
                aria-label={p.name}
                disabled={busy}
                value={p.manual ? (p.memberId ?? "none") : "auto"}
                onChange={(e) => {
                  const v = e.target.value;
                  void run(() => assignPlayer(clubId, tournament.id, v === "auto" ? { playerId: p.id, auto: true } : { playerId: p.id, memberId: v === "none" ? null : v }));
                }}
              >
                <option value="auto">{t("automatic", { name: (!p.manual && members.find((m) => m.id === p.memberId)?.name) || "–" })}</option>
                <option value="none">{t("noMember")}</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              {!p.memberId && (
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => addMember(clubId, { name: p.name, fideId: p.fideId, nationalId: p.nationalId }))}>
                  {t("addMember")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}
