import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { TiebreakLabel } from "@/components/tournament/tiebreak-label";
import { phaseRanges, roundPhasesOf } from "@/lib/round-phases/phases";
import { calculateStandings } from "@/lib/tiebreak/calculator";
import type { StandingsResult, StandingsScope } from "@/lib/tiebreak/types";
import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import { isSystem } from "@/lib/tournament-types";
import { withdrawnRowClass } from "@/lib/withdrawn-row";
import { PhaseTitle } from "./phase-ranges";

/**
 * Under the overall table: one table per section of rounds played so far,
 * unweighted (src/lib/round-phases/phases.ts). Nothing without sections.
 */
export async function PhaseTables({
  tournament,
  round,
  groups,
  group,
  playerPath,
}: {
  tournament: { id: string; type: string; rounds: number; roundPhases?: string | null };
  /** The round the overall table is shown after. */
  round: number;
  /** The groups of a grouped stage; absent = one table. */
  groups?: { label: string; scope: StandingsScope }[] | null;
  /** The WAM group on show; null = all. */
  group?: string | null;
  /** Where a player's name leads. */
  playerPath?: string;
}) {
  const phases = roundPhasesOf(tournament);
  if (!phases) return null;
  const wam = isSystem(tournament.type, "WAM");
  const started = phaseRanges(phases, tournament.rounds).filter((p) => p.from <= round);
  const tables = await Promise.all(
    started.map(async (range): Promise<{ label: string | null; standings: StandingsResult }[]> => {
      if (wam) {
        const { groups: all } = await calculateWamStandings(tournament.id, { upToRound: round, phase: range.index });
        // A group nobody has: all of them, as in the overall table.
        const one = all.some((g) => g.groupName === group);
        return all.filter((g) => !one || g.groupName === group).map((g) => ({ label: g.groupName, standings: g.standings }));
      }
      return Promise.all(
        (groups?.length ? groups : [{ label: null, scope: undefined }]).map(async ({ label, scope }) => ({
          label,
          standings: await calculateStandings(tournament.id, round, scope, { phase: range.index }),
        })),
      );
    }),
  );
  const t = await getTranslations("roundPhases");
  const ts = await getTranslations("standings");
  const tc = await getTranslations("common");
  const format = await getFormat();

  return (
    <section data-testid="phase-tables" aria-labelledby="phase-tables-title" style={{ marginTop: 28 }}>
      <h3 id="phase-tables-title" className="bg-h3" style={{ marginBottom: 4 }}>{t("tables")}</h3>
      <p style={{ margin: "0 0 14px", fontSize: "0.8125rem", color: "var(--bg-muted)" }}>{t("tablesHint")}</p>
      {started.map((range, i) => (
        <div key={range.index} data-testid="phase-table" style={{ marginBottom: 22 }}>
          <h4 style={{ fontSize: "1rem", fontWeight: 600, margin: "0 0 8px" }}>
            <PhaseTitle range={range} />
          </h4>
          <div style={{ display: "grid", gap: 14 }}>
            {tables[i].map(({ label, standings }) => (
              <div key={label ?? "all"} style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}>
                <table className="bg-table">
                  {label !== null && (
                    <caption style={{ textAlign: "start", padding: "6px 10px", fontWeight: 600 }}>{/^\d+$/.test(label) || label.length === 1 ? `${tc("group")} ${label}` : label}</caption>
                  )}
                  <thead>
                    <tr>
                      <th className="rank">{ts("rank")}</th>
                      <th>{tc("name")}</th>
                      <th className="right">{tc("score")}</th>
                      {standings.tiebreakColumns.map((col) => (
                        <th key={col.type} className="right">
                          <TiebreakLabel column={col} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {standings.rows.map((row) => (
                      <tr key={row.playerId} className={withdrawnRowClass("", row.withdrawn)}>
                        <td className="num">{row.rank}</td>
                        <td style={{ fontWeight: 500, overflowWrap: "anywhere" }}>
                          {playerPath ? (
                            <Link href={`${playerPath}/${row.playerId}`} style={{ color: "inherit" }}>{row.name}</Link>
                          ) : (
                            row.name
                          )}
                        </td>
                        <td className="num right" style={{ fontWeight: 700 }}>{format.score(row.score)}</td>
                        {row.tiebreaks.map((tb, k) => (
                          <td key={k} className="num right">{format.tiebreak(tb.value)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
