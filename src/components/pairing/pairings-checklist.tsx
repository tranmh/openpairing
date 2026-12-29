"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { ChecklistEntry } from "@/lib/checklist/build-checklist";

interface PairingsChecklistProps {
  entries: ChecklistEntry[];
  totalRounds: number;
}

export function PairingsChecklist({
  entries,
  totalRounds,
}: PairingsChecklistProps) {
  const t = useTranslations("pairing");
  const tc = useTranslations("common");
  if (entries.length === 0) {
    return (
      <div className="py-8 text-center text-muted-foreground">
        {t("noPlayerData")}
      </div>
    );
  }

  return (
    <div className="rounded-md border overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/50">
            <th className="w-12 px-3 py-2 text-left font-medium">#</th>
            <th className="px-3 py-2 text-left font-medium">{tc("name")}</th>
            <th className="w-16 px-3 py-2 text-right font-medium">{tc("rating")}</th>
            <th className="w-16 px-3 py-2 text-right font-medium">{tc("score")}</th>
            {Array.from({ length: totalRounds }, (_, i) => (
              <th
                key={i}
                className="w-10 px-2 py-2 text-center font-medium"
              >
                R{i + 1}
              </th>
            ))}
            <th className="w-16 px-3 py-2 text-center font-medium">{t("float")}</th>
            <th className="px-3 py-2 text-left font-medium">{t("opponents")}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.playerId} className="border-b">
              <td className="px-3 py-2 text-muted-foreground">
                {entry.startingRank}
              </td>
              <td className="px-3 py-2 font-medium">{entry.name}</td>
              <td className="px-3 py-2 text-right text-muted-foreground">
                {entry.rating}
              </td>
              <td className="px-3 py-2 text-right font-medium">
                {entry.score}
              </td>
              {entry.colorHistory.map((color, i) => (
                <td
                  key={i}
                  className={`px-2 py-2 text-center text-xs font-medium ${
                    color === "W"
                      ? "bg-amber-50 text-amber-800"
                      : color === "B"
                        ? "bg-slate-200 text-slate-800"
                        : color === "bye"
                          ? "bg-gray-100 text-gray-500"
                          : ""
                  }`}
                >
                  {color === "W" ? "W" : color === "B" ? "B" : color === "bye" ? "-" : ""}
                </td>
              ))}
              <td className="px-3 py-2 text-center">
                {entry.floatStatus === "up" && (
                  <Badge variant="outline" className="text-blue-600 border-blue-300 text-xs">
                    {t("up")}
                  </Badge>
                )}
                {entry.floatStatus === "down" && (
                  <Badge variant="outline" className="text-orange-600 border-orange-300 text-xs">
                    {t("down")}
                  </Badge>
                )}
              </td>
              <td className="px-3 py-2 text-xs text-muted-foreground">
                {entry.opponents
                  .filter((o): o is { name: string; result: string } => o !== null)
                  .map((o) => `${o.name}(${o.result})`)
                  .join(", ")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
