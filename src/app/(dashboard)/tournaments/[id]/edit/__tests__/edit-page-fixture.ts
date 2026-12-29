/**
 * The row `db.tournament.findUnique` answers on the edit page: every field the
 * page SELECTS gets a value (a Date for the date columns, a distinct string
 * otherwise), so a field the page reads but does not select stays undefined.
 */
const DATE_FIELDS = new Set([
  "dateFrom",
  "dateTo",
  "cutoffDate",
  "registrationDeadline",
  "fideModeRevokedAt",
]);

export function rowFromSelect(
  select: Record<string, unknown>,
  patch: Record<string, unknown> = {},
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const key of Object.keys(select)) {
    if (key === "_count") row[key] = { players: 0, teams: 0, roundsList: 0 };
    else if (key === "tiebreakConfigs" || key === "categoryConfigs" || key === "stages") row[key] = [];
    else if (key === "type") row[key] = "SWISS";
    else if (DATE_FIELDS.has(key)) row[key] = new Date("2026-05-01T10:30:00Z");
    else row[key] = `value:${key}`;
  }
  return { ...row, ...patch };
}
