"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { SeasonCalendar } from "@/lib/league/calendar-load";
import type { SeasonCalendarPut } from "@/lib/validations/match-facts";
import { loadSeasonCalendar, putSeasonCalendar } from "./match-facts-api";
import { isoFromLocal, localParts } from "./match-facts-logic";
import { TimeZoneNote } from "./time-zone-note";

interface DayRow {
  date: string;
  time: string;
  isCentral: boolean;
  centralVenueId: string;
}

type Grid = Record<string, Record<number, DayRow>>;

const EMPTY_ROW: DayRow = { date: "", time: "", isCentral: false, centralVenueId: "" };

function gridOf(calendar: SeasonCalendar): Grid {
  const grid: Grid = {};
  for (const d of calendar.divisions) {
    grid[d.id] = {};
    for (let r = 1; r <= d.rounds; r++) grid[d.id][r] = { ...EMPTY_ROW };
    for (const m of d.matchDays) {
      grid[d.id][m.roundNumber] = { ...localParts(m.dateTime), isCentral: m.isCentral, centralVenueId: m.centralVenueId ?? "" };
    }
  }
  return grid;
}

/** The PUT body of the grid: every division, its rounds with a date (a round without one has no match day: `replace`). */
export function calendarBody(calendar: SeasonCalendar, grid: Grid): SeasonCalendarPut {
  return {
    // The grid shows every round of every division: its list is the whole
    // calendar (a date cleared in the grid drops the match day).
    replace: true,
    divisions: calendar.divisions.map((d) => ({
      tournamentId: d.id,
      matchDays: Object.entries(grid[d.id] ?? {})
        .map(([round, row]) => ({ roundNumber: Number(round), row, dateTime: isoFromLocal(row.date, row.time) }))
        .filter((x): x is typeof x & { dateTime: string } => x.dateTime !== null)
        .map(({ roundNumber, row, dateTime }) => ({
          roundNumber,
          dateTime,
          isCentral: row.isCentral,
          centralVenueId: row.isCentral && row.centralVenueId ? row.centralVenueId : null,
        })),
    })),
  };
}

/**
 * The season calendar (docs/plans/team-leagues.md, Phase 3): the match days
 * of every division of a league season in one grid — date and time per
 * round, central rounds with their venue — and the conflict notices over the
 * season's fixtures. Saving applies it to every division (a match without a
 * date of its own follows its round's day).
 */
export function SeasonCalendarDialog({ seasonId }: { seasonId: string }) {
  const t = useTranslations("seasonCalendar");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [calendar, setCalendar] = useState<SeasonCalendar | null>(null);
  const [grid, setGrid] = useState<Grid>({});
  const [saving, setSaving] = useState(false);

  async function openDialog() {
    setOpen(true);
    const r = await loadSeasonCalendar(seasonId);
    if (!r.ok) {
      toast.error(r.error || t("loadFailed"));
      return;
    }
    setCalendar(r.data);
    setGrid(gridOf(r.data));
  }

  function setCell(divisionId: string, round: number, patch: Partial<DayRow>) {
    setGrid((g) => ({ ...g, [divisionId]: { ...g[divisionId], [round]: { ...(g[divisionId]?.[round] ?? EMPTY_ROW), ...patch } } }));
  }

  async function save() {
    if (!calendar) return;
    setSaving(true);
    const r = await putSeasonCalendar(seasonId, calendarBody(calendar, grid));
    setSaving(false);
    if (!r.ok) {
      toast.error(r.error || t("saveFailed"));
      return;
    }
    setCalendar(r.data);
    setGrid(gridOf(r.data));
    toast.success(t("saved"));
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => void openDialog()} data-testid="season-calendar-open">
        {t("open")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto" data-testid="season-calendar-dialog">
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription>{t("description")}</DialogDescription>
          </DialogHeader>
          <TimeZoneNote />
          {!calendar ? (
            <p className="text-sm text-muted-foreground">{tc("loading")}</p>
          ) : calendar.divisions.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("empty")}</p>
          ) : (
            <div className="space-y-6 text-sm">
              {calendar.notices.length > 0 && (
                <div role="status" className="rounded border border-amber-600 p-2" data-testid="season-calendar-notices">
                  <p className="font-medium">{t("noticesTitle")}</p>
                  <ul className="list-disc pl-5">
                    {calendar.notices.map((n, i) => (
                      <li key={i}>
                        {n.code === "VENUE_CLASH"
                          ? t("notice.VENUE_CLASH", { venue: n.venueName, count: n.teamPairingIds.length })
                          : t("notice.TEAM_TWICE_ON_DAY", { day: n.day })}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {calendar.divisions.map((d) => (
                <section key={d.id} aria-labelledby={`cal-${d.id}`}>
                  <h3 id={`cal-${d.id}`} className="mb-2 font-semibold">
                    {d.name}
                  </h3>
                  <table className="w-full">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="w-16 py-1">{t("round")}</th>
                        <th className="py-1">{t("date")}</th>
                        <th className="py-1">{t("time")}</th>
                        <th className="py-1">{t("central")}</th>
                        <th className="py-1">{t("venue")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(grid[d.id] ?? {}).map(([round, row]) => {
                        const r = Number(round);
                        return (
                          <tr key={round} className="border-b last:border-0">
                            <td className="py-1">{r}</td>
                            <td className="py-1">
                              <input
                                type="date"
                                className="bg-input"
                                aria-label={t("dateOf", { division: d.name, round: r })}
                                value={row.date}
                                onChange={(e) => setCell(d.id, r, { date: e.target.value })}
                                data-testid="calendar-date"
                              />
                            </td>
                            <td className="py-1">
                              <input
                                type="time"
                                className="bg-input"
                                aria-label={t("timeOf", { division: d.name, round: r })}
                                value={row.time}
                                onChange={(e) => setCell(d.id, r, { time: e.target.value })}
                              />
                            </td>
                            <td className="py-1">
                              <input
                                type="checkbox"
                                aria-label={t("centralOf", { division: d.name, round: r })}
                                checked={row.isCentral}
                                onChange={(e) => setCell(d.id, r, { isCentral: e.target.checked })}
                              />
                            </td>
                            <td className="py-1">
                              {row.isCentral && (
                                <select
                                  className="bg-input"
                                  aria-label={t("venueOf", { division: d.name, round: r })}
                                  value={row.centralVenueId}
                                  onChange={(e) => setCell(d.id, r, { centralVenueId: e.target.value })}
                                >
                                  <option value="">{t("noVenue")}</option>
                                  {calendar.venues.map((v) => (
                                    <option key={v.id} value={v.id}>
                                      {v.clubName}: {v.name}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </section>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {tc("close")}
            </Button>
            <Button type="button" disabled={!calendar || saving} onClick={() => void save()} data-testid="season-calendar-save">
              {tc("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
