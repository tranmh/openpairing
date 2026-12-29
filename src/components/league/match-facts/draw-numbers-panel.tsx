"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { loadDrawNumbers, putDrawNumbers, type DrawNumberTeam } from "./match-facts-api";

/**
 * The draw numbers of a team round robin (docs/plans/team-leagues.md,
 * Phase 3): each team's number in the Berger table, set by hand or drawn by
 * lot, before the schedule is generated. A team without a number takes the
 * next free one in the team order. Read-only once the schedule exists.
 */
export function DrawNumbersPanel({ tournamentId, readOnly, hasRounds }: { tournamentId: string; readOnly: boolean; hasRounds: boolean }) {
  const t = useTranslations("drawNumbers");
  const tc = useTranslations("common");
  const [teams, setTeams] = useState<DrawNumberTeam[] | null>(null);
  const [size, setSize] = useState(0);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const locked = readOnly || hasRounds;

  function show(data: { size: number; teams: DrawNumberTeam[] }) {
    setTeams(data.teams);
    setSize(data.size);
    setValues(Object.fromEntries(data.teams.map((x) => [x.id, x.drawNumber === null ? "" : String(x.drawNumber)])));
  }

  useEffect(() => {
    void loadDrawNumbers(tournamentId).then((r) => r.ok && show(r.data));
  }, [tournamentId]);

  async function send(body: Parameters<typeof putDrawNumbers>[1]) {
    setSaving(true);
    const r = await putDrawNumbers(tournamentId, body);
    setSaving(false);
    if (!r.ok) {
      toast.error(r.error || t("failed"));
      return;
    }
    show(r.data);
    toast.success(t("saved"));
  }

  if (!teams) return null;
  return (
    <section className="space-y-2 rounded border p-3" data-testid="draw-numbers-panel">
      <h3 className="font-medium">{t("title")}</h3>
      <p className="text-sm text-muted-foreground">{locked && hasRounds ? t("locked") : t("description", { size })}</p>
      <table className="w-full max-w-md text-sm">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="py-1">{t("team")}</th>
            <th className="w-28 py-1">{t("number")}</th>
          </tr>
        </thead>
        <tbody>
          {teams.map((team) => (
            <tr key={team.id} className="border-b last:border-0">
              <td className="py-1">
                {team.name}
                {!team.active && <span className="ml-1 text-muted-foreground">({t("withdrawn")})</span>}
              </td>
              <td className="py-1">
                {locked || !team.active ? (
                  (team.drawNumber ?? "—")
                ) : (
                  <input
                    type="number"
                    min={1}
                    max={size}
                    aria-label={t("numberOf", { team: team.name })}
                    className="bg-input w-20"
                    value={values[team.id] ?? ""}
                    onChange={(e) => setValues((v) => ({ ...v, [team.id]: e.target.value }))}
                    data-testid="draw-number-input"
                  />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!locked && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={saving}
            onClick={() =>
              void send({
                mode: "set",
                drawNumbers: teams.filter((x) => x.active).map((x) => ({ teamId: x.id, drawNumber: values[x.id] ? Number(values[x.id]) : null })),
              })
            }
            data-testid="draw-numbers-save"
          >
            {tc("save")}
          </Button>
          <Button size="sm" variant="outline" disabled={saving} onClick={() => void send({ mode: "lot" })} data-testid="draw-numbers-lot">
            {t("lot")}
          </Button>
          <Button size="sm" variant="outline" disabled={saving} onClick={() => void send({ mode: "clear" })}>
            {t("clear")}
          </Button>
        </div>
      )}
    </section>
  );
}
