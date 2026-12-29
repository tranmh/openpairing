import { createEvents, type EventAttributes, type DateArray } from "ics";

export interface TournamentEventInput {
  id: string;
  name: string;
  publicSlug: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
  location: string | null;
  description?: string | null;
}

function toDateArray(d: Date): DateArray {
  return [
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
    d.getUTCHours(),
    d.getUTCMinutes(),
  ];
}

function toEvent(t: TournamentEventInput, baseUrl: string): EventAttributes | null {
  if (!t.dateFrom) return null;
  const start = toDateArray(t.dateFrom);
  const url = `${baseUrl}/public/tournaments/${t.publicSlug ?? t.id}`;
  // ics requires either `end` or `duration` — use 1-day default when missing.
  const base: EventAttributes = t.dateTo
    ? {
        uid: `${t.id}@openpairing2`,
        title: t.name,
        start,
        startInputType: "utc",
        end: toDateArray(t.dateTo),
        endInputType: "utc",
        location: t.location ?? undefined,
        description: t.description ?? `Tournament page: ${url}`,
        url,
        productId: "OpenPairing2/landing",
      }
    : {
        uid: `${t.id}@openpairing2`,
        title: t.name,
        start,
        startInputType: "utc",
        duration: { days: 1 },
        location: t.location ?? undefined,
        description: t.description ?? `Tournament page: ${url}`,
        url,
        productId: "OpenPairing2/landing",
      };
  return base;
}

export function buildCalendar(
  tournaments: TournamentEventInput[],
  baseUrl: string,
): { value: string; error?: string } {
  const events = tournaments
    .map((t) => toEvent(t, baseUrl))
    .filter((e): e is EventAttributes => e !== null);
  if (events.length === 0) {
    return {
      value:
        "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:OpenPairing2/landing\r\nEND:VCALENDAR\r\n",
    };
  }
  const { error, value } = createEvents(events);
  if (error || !value) {
    return { value: "", error: error?.message ?? "Unknown ics error" };
  }
  return { value };
}

export function buildSingleEvent(
  tournament: TournamentEventInput,
  baseUrl: string,
): { value: string; error?: string } {
  return buildCalendar([tournament], baseUrl);
}
