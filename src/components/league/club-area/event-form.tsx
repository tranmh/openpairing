"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { useClubAction } from "@/components/league/rating/use-club-action";
import { createClubEvent } from "@/components/league/rating/rating-api";
import { RATING_MODES } from "@/lib/club-rating/settings";
import { MatchSettingsFields } from "@/components/match-format/match-settings";
import { MATCH_SETTINGS, type MatchSettings } from "@/lib/match-format/preset";
import { isSwissSystem } from "@/lib/tournament-types";
import { CLUB_EVENT_TYPES, type ClubEventValues } from "@/lib/validations/club-rating";

/** The few facts a club evening needs; everything else has the usual defaults and stays editable in the tournament. */
export function EventForm({ clubId, members, today }: { clubId: string; members: { id: string; name: string }[]; today: string }) {
  const t = useTranslations("clubRating");
  const tc = useTranslations("common");
  const tt = useTranslations("tournament");
  const te = useTranslations("event.fields");
  const tm = useTranslations("timeControlType");
  const tType = useTranslations("tournamentType");
  const tp = useTranslations("player");
  const tn = useTranslations("team");
  const ids = useId();
  const router = useRouter();
  const { busy, run } = useClubAction();
  const { register, handleSubmit, control, setValue } = useForm<ClubEventValues>({
    defaultValues: { name: "", type: "SWISS", timeControlType: "RAPID", rounds: 5, dateFrom: today, dateTo: today, memberIds: members.map((m) => m.id), countsForRating: true, membersOnly: true },
  });
  const [type, from, chosen] = useWatch({ control, name: ["type", "dateFrom", "memberIds"] });
  const all = chosen.length === members.length;
  const tMatch = useTranslations("matchFormat");
  // A 1-against-1 match: its settings and the two players, apart from the members ticked for the other types.
  const [match, setMatch] = useState<MatchSettings | null>(null);
  const [pair, setPair] = useState<[string, string]>(["", ""]);
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name;
  const names: [string, string] | undefined = nameOf(pair[0]) && nameOf(pair[1]) ? [nameOf(pair[0])!, nameOf(pair[1])!] : undefined;
  const incomplete = match ? !names || pair[0] === pair[1] : chosen.length < 2;

  return (
    <form
      className="space-y-4"
      data-testid="club-event-form"
      onSubmit={handleSubmit((v) => run(() => createClubEvent(clubId, match ? { ...v, type: "KNOCKOUT", timeControlType: match.matchSections[0].format, memberIds: pair, match } : v), (d) => router.push(`/league/my/clubs/${clubId}/tournaments/${d.id}`)))}
    >
      <label className="bg-field" htmlFor={`${ids}-name`}>
        <span className="bg-label">{tt("tournamentName")}</span>
        <input id={`${ids}-name`} required maxLength={200} className="bg-input" {...register("name")} />
      </label>
      <div className="bg-grid-3">
        <label className="bg-field" htmlFor={`${ids}-type`}>
          <span className="bg-label">{tt("tournamentType")}</span>
          <select id={`${ids}-type`} className="bg-select" value={match ? "MATCH" : type} onChange={(e) => {
            setMatch(e.target.value === "MATCH" ? MATCH_SETTINGS : null);
            setValue("type", e.target.value === "MATCH" ? "KNOCKOUT" : (e.target.value as ClubEventValues["type"]));
          }}>
            {CLUB_EVENT_TYPES.map((x) => (
              <option key={x} value={x}>
                {tType(x)}
              </option>
            ))}
            <option value="MATCH">{tType("MATCH")}</option>
          </select>
        </label>
        {!match && (
        <label className="bg-field" htmlFor={`${ids}-mode`}>
          <span className="bg-label">{t("mode")}</span>
          <select id={`${ids}-mode`} className="bg-select" {...register("timeControlType")}>
            {RATING_MODES.map((m) => (
              <option key={m} value={m}>
                {tm(m)}
              </option>
            ))}
          </select>
        </label>
        )}
        {isSwissSystem(type) && (
          <label className="bg-field" htmlFor={`${ids}-rounds`}>
            <span className="bg-label">{tc("rounds")}</span>
            <input id={`${ids}-rounds`} type="number" min={1} max={99} required className="bg-input" {...register("rounds", { valueAsNumber: true })} />
          </label>
        )}
        <label className="bg-field" htmlFor={`${ids}-from`}>
          <span className="bg-label">{te("dateFrom")}</span>
          <input
            id={`${ids}-from`}
            type="date"
            required
            className="bg-input"
            {...register("dateFrom", { onChange: (e: { target: { value: string } }) => setValue("dateTo", e.target.value) })}
          />
        </label>
        <label className="bg-field" htmlFor={`${ids}-to`}>
          <span className="bg-label">{te("dateTo")}</span>
          <input id={`${ids}-to`} type="date" required min={from} className="bg-input" {...register("dateTo")} />
        </label>
      </div>
      <div className="space-y-1 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" {...register("countsForRating")} />
          {t("counts")}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" {...register("membersOnly")} />
          {t("membersOnly")}
        </label>
      </div>
      {match && (
        <>
          <div className="bg-grid-2">
            {([0, 1] as const).map((i) => (
              <label key={i} className="bg-field" htmlFor={`${ids}-player-${i}`}>
                <span className="bg-label">{tMatch("player", { n: i + 1 })}</span>
                <select id={`${ids}-player-${i}`} className="bg-select" required value={pair[i]} onChange={(e) => setPair(i === 0 ? [e.target.value, pair[1]] : [pair[0], e.target.value])}>
                  <option value="">–</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id} disabled={m.id === pair[1 - i]}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <MatchSettingsFields value={match} onChange={(patch) => setMatch({ ...match, ...patch })} players={names} />
        </>
      )}
      {!match && (
      <fieldset className="space-y-2 text-sm">
        <legend className="bg-label">
          {tn("members")} ({chosen.length}/{members.length})
        </legend>
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" checked={all} onChange={() => setValue("memberIds", all ? [] : members.map((m) => m.id))} />
          {tp("selectAll")}
        </label>
        <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {members.map((m) => (
            <label key={m.id} className="flex min-w-0 items-center gap-2">
              <input
                type="checkbox"
                checked={chosen.includes(m.id)}
                onChange={(e) => setValue("memberIds", e.target.checked ? [...chosen, m.id] : chosen.filter((x) => x !== m.id))}
              />
              <span className="truncate">{m.name}</span>
            </label>
          ))}
        </div>
        <small className="block text-muted-foreground">{t("seedHelp")}</small>
      </fieldset>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || incomplete}>
          {tt("createTournament")}
        </Button>
        <Link href={`/league/my/clubs/${clubId}/tournaments`} className="bg-btn ghost">
          {tc("cancel")}
        </Link>
      </div>
    </form>
  );
}
