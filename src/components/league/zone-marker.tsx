/**
 * The promotion / relegation zone of a league table row (team leagues,
 * docs/plans/team-leagues.md, Phase 2), shared by the dashboard, public and
 * kiosk standings. Never colour alone: an arrow with a text alternative, a
 * title, and a legend under the table; the row's coloured left edge only
 * repeats it. A shared rank across a zone border is marked "undecided"
 * (outlined arrow). No hooks: rendered by server and client components, the
 * caller passes the translated labels.
 */
import { divisionZones, hasZones, type ZoneMark, type ZoneSlots } from "@/lib/league/zones";

export interface ZoneLabels {
  promotion: string;
  relegation: string;
  undecided: string;
  legendTitle: string;
  /** The PLAYOFF marker (a play-off place, Phase 2b): "Play-off (promotion)" / "(relegation)". */
  playoffPromotion?: string;
  playoffRelegation?: string;
}

/** The labels from the `league` namespace's translator (`useTranslations("league")` / `getTranslations("league")`). */
export function zoneLabelsFrom(tl: (key: string) => string): ZoneLabels {
  return {
    promotion: tl("zones.promotion"),
    relegation: tl("zones.relegation"),
    undecided: tl("zones.undecided"),
    legendTitle: tl("zones.legend"),
    playoffPromotion: tl("zones.playoffPromotion"),
    playoffRelegation: tl("zones.playoffRelegation"),
  };
}

/** The marks of a table's rows by team id; empty when the division has no zones. */
export function zoneMarksByTeam(
  rows: readonly { teamId: string; rank: number; withdrawn?: boolean }[],
  slots: ZoneSlots | null | undefined,
): Map<string, ZoneMark> {
  if (!slots || !hasZones(slots)) return new Map();
  const marks = divisionZones(rows, slots);
  return new Map(rows.map((r, i) => [r.teamId, marks[i]]));
}

/** The row's left edge: repeats the marker for sighted users (not its only cue). */
export function zoneRowClass(mark: ZoneMark | undefined): string {
  if (!mark?.zone) return "";
  return mark.zone === "PROMOTION" ? "border-l-4 border-l-emerald-600" : "border-l-4 border-l-red-600";
}

/** The mark's text ("Promotion zone (undecided: …)"): the marker's title, the Excel export's zone column. */
export function zoneText(mark: ZoneMark, labels: ZoneLabels): string {
  const base = mark.playoff
    ? (mark.zone === "PROMOTION" ? labels.playoffPromotion : labels.playoffRelegation) ??
      (mark.zone === "PROMOTION" ? labels.promotion : labels.relegation)
    : mark.zone === "PROMOTION"
      ? labels.promotion
      : labels.relegation;
  return mark.undecided ? `${base} (${labels.undecided})` : base;
}

function zoneGlyph(mark: ZoneMark): string {
  if (mark.playoff) return mark.zone === "PROMOTION" ? "◇" : "◆";
  if (mark.zone === "PROMOTION") return mark.undecided ? "△" : "▲";
  return mark.undecided ? "▽" : "▼";
}

export function ZoneMarker({ mark, labels }: { mark: ZoneMark | undefined; labels: ZoneLabels }) {
  if (!mark?.zone) return null;
  const text = zoneText(mark, labels);
  const glyph = zoneGlyph(mark);
  return (
    <span
      className={mark.zone === "PROMOTION" ? "ml-1 text-emerald-700" : "ml-1 text-red-700"}
      title={text}
      data-zone={mark.zone}
      data-undecided={mark.undecided ? "true" : undefined}
      data-playoff={mark.playoff ? "true" : undefined}
    >
      <span aria-hidden="true">{glyph}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

/** The legend under a table with zones: only the markers the table shows. */
export function ZoneLegend({ marks, labels }: { marks: Map<string, ZoneMark>; labels: ZoneLabels }) {
  const shown = [...marks.values()];
  const has = (zone: "PROMOTION" | "RELEGATION") => shown.some((m) => m.zone === zone && !m.playoff);
  const playoff = (zone: "PROMOTION" | "RELEGATION") => shown.some((m) => m.zone === zone && m.playoff);
  const undecided = shown.some((m) => m.zone && m.undecided);
  if (!shown.some((m) => m.zone)) return null;
  return (
    <p className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground" data-testid="zone-legend">
      <span className="font-medium">{labels.legendTitle}:</span>
      {has("PROMOTION") && (
        <span>
          <span aria-hidden="true" className="text-emerald-700">
            ▲
          </span>{" "}
          {labels.promotion}
        </span>
      )}
      {has("RELEGATION") && (
        <span>
          <span aria-hidden="true" className="text-red-700">
            ▼
          </span>{" "}
          {labels.relegation}
        </span>
      )}
      {playoff("PROMOTION") && (
        <span>
          <span aria-hidden="true" className="text-emerald-700">
            ◇
          </span>{" "}
          {labels.playoffPromotion ?? labels.promotion}
        </span>
      )}
      {playoff("RELEGATION") && (
        <span>
          <span aria-hidden="true" className="text-red-700">
            ◆
          </span>{" "}
          {labels.playoffRelegation ?? labels.relegation}
        </span>
      )}
      {undecided && (
        <span>
          <span aria-hidden="true">△ ▽</span> {labels.undecided}
        </span>
      )}
    </p>
  );
}
