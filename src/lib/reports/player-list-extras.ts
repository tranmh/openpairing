/**
 * The two optional columns of the start lists (starting-rank and alphabetical
 * list; docs/plans/jonas-swt-overwrite-remarks-age-class.md, Phase B): the
 * age class (from `Tournament.ageGroups` + `cutoffDate`, src/lib/category/age-class.ts)
 * and the public remark. Never the staff remark: start lists are printed and
 * handed out.
 *
 * One rule for both surfaces (HTML is the reference, Excel loads through the
 * same helpers): without a saved layout, the age-class column shows when the
 * tournament has age classes and the remark column when an active player has
 * a public remark; the Excel export adds the same columns under the same rule.
 * A saved layout decides for itself (the columns are offered hidden).
 */
import {
  ageClassFor,
  ageClassLabel,
  effectiveAgeClassCutoff,
  parseAgeClasses,
} from "@/lib/category/age-class";

export interface PlayerListAgeSource {
  ageGroups: string | null;
  cutoffDate: Date | null;
  dateFrom: Date | null;
}

export interface PlayerListExtras {
  /** "U12" etc.; null without a birth date or older than every class. */
  ageClass: string | null;
  /** Trimmed; null when empty. */
  publicRemark: string | null;
}

export interface PlayerListOptionalColumns {
  ageClass: boolean;
  publicRemark: boolean;
}

/** The extras of each row, for one tournament. */
export function playerListExtrasFor(
  tournament: PlayerListAgeSource,
): (player: { birthDate: Date | null; publicRemark: string | null }) => PlayerListExtras {
  const classes = parseAgeClasses(tournament.ageGroups);
  const cutoff = effectiveAgeClassCutoff(tournament.cutoffDate, tournament.dateFrom);
  return (player) => {
    const years = classes.length > 0 ? ageClassFor(player.birthDate, classes, cutoff) : null;
    return {
      ageClass: years === null ? null : ageClassLabel(years),
      publicRemark: player.publicRemark?.trim() || null,
    };
  };
}

/** Which optional columns a start list shows without a saved layout. */
export function playerListOptionalColumns(
  tournament: PlayerListAgeSource,
  rows: { publicRemark: string | null }[],
): PlayerListOptionalColumns {
  return {
    ageClass: parseAgeClasses(tournament.ageGroups).length > 0,
    publicRemark: rows.some((r) => !!r.publicRemark?.trim()),
  };
}
