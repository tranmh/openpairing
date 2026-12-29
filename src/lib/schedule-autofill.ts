interface AutoFillInput {
  startDate: string; // "YYYY-MM-DD"
  startTime: string; // "HH:MM"
  intervalHours: number;
  roundCount: number;
}

interface ScheduleEntry {
  roundNumber: number;
  dateTime: string; // ISO string
}

/**
 * Round k starts (k - 1) intervals after the first round (the start is read
 * in the browser's time zone). An interval of whole days ("daily", "weekly")
 * is counted in calendar days, so the rounds keep their time of day across a
 * DST switch instead of moving by an hour. Any other interval is elapsed
 * time: counted on the wall clock, two rounds an hour apart across the
 * spring switch at night would both land on the hour after the gap.
 */
export function generateScheduleDates(input: AutoFillInput): ScheduleEntry[] {
  const { startDate, startTime, intervalHours, roundCount } = input;
  const start = new Date(`${startDate}T${startTime}:00`);
  const entries: ScheduleEntry[] = [];
  const wholeDays = intervalHours > 0 && intervalHours % 24 === 0;

  for (let i = 0; i < roundCount; i++) {
    const dt = wholeDays
      ? new Date(
          start.getFullYear(),
          start.getMonth(),
          start.getDate() + (i * intervalHours) / 24,
          start.getHours(),
          start.getMinutes(),
        )
      : new Date(start.getTime() + Math.round(i * intervalHours * 60) * 60 * 1000);
    entries.push({
      roundNumber: i + 1,
      dateTime: dt.toISOString(),
    });
  }

  return entries;
}
