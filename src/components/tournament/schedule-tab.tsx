"use client";

import { useState, useEffect, useCallback, useId } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { generateScheduleDates } from "@/lib/schedule-autofill";
import { apiFetch } from "@/lib/client/api-fetch";

interface ScheduleEntry {
  roundNumber: number;
  dateTime: string;
}

interface ScheduleTabProps {
  tournamentId: string;
  totalRounds: number;
}

export function ScheduleTab({ tournamentId, totalRounds }: ScheduleTabProps) {
  const t = useTranslations("schedule");
  const tc = useTranslations("common");
  const fieldId = useId();
  const [schedules, setSchedules] = useState<Map<number, { date: string; time: string }>>(new Map());
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  // Auto-fill state
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [interval, setInterval] = useState("24");
  const [customHours, setCustomHours] = useState("4");

  const fetchSchedules = useCallback(async () => {
    try {
      const res = await apiFetch<{ schedules: ScheduleEntry[] }>(`/api/tournaments/${tournamentId}/schedule`, {
        errorBody: "skip",
      });
      if (!res.ok) return;
      const data = res.data;
      const map = new Map<number, { date: string; time: string }>();
      for (const s of data.schedules as ScheduleEntry[]) {
        const dt = new Date(s.dateTime);
        map.set(s.roundNumber, {
          date: dt.toISOString().split("T")[0],
          time: dt.toTimeString().slice(0, 5),
        });
      }
      setSchedules(map);
    } finally {
      setLoading(false);
    }
  }, [tournamentId]);

  useEffect(() => {
    fetchSchedules();
  }, [fetchSchedules]);

  function handleDateChange(roundNumber: number, date: string) {
    setSchedules((prev) => {
      const next = new Map(prev);
      const existing = next.get(roundNumber) || { date: "", time: "" };
      next.set(roundNumber, { ...existing, date });
      return next;
    });
  }

  function handleTimeChange(roundNumber: number, time: string) {
    setSchedules((prev) => {
      const next = new Map(prev);
      const existing = next.get(roundNumber) || { date: "", time: "" };
      next.set(roundNumber, { ...existing, time });
      return next;
    });
  }

  function handleAutoFill() {
    if (!startDate || !startTime) return;
    const hours = interval === "custom" ? Number(customHours) : Number(interval);
    if (hours <= 0) return;

    const entries = generateScheduleDates({
      startDate,
      startTime,
      intervalHours: hours,
      roundCount: totalRounds,
    });

    const map = new Map<number, { date: string; time: string }>();
    for (const entry of entries) {
      const dt = new Date(entry.dateTime);
      map.set(entry.roundNumber, {
        date: dt.toISOString().split("T")[0],
        time: dt.toTimeString().slice(0, 5),
      });
    }
    setSchedules(map);
  }

  function handleClear() {
    setSchedules(new Map());
  }

  async function handleSave() {
    setSaving(true);
    try {
      const entries: { roundNumber: number; dateTime: string }[] = [];
      for (let r = 1; r <= totalRounds; r++) {
        const entry = schedules.get(r);
        if (entry?.date && entry?.time) {
          entries.push({
            roundNumber: r,
            dateTime: new Date(`${entry.date}T${entry.time}:00`).toISOString(),
          });
        }
      }

      const res = await apiFetch(`/api/tournaments/${tournamentId}/schedule`, {
        method: "PUT",
        body: { schedules: entries },
        parse: "none",
        errorBody: "skip",
      });

      if (!res.ok) {
        toast.error(t("failedToSave"));
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-muted-foreground">{t("loadingSchedule")}</p>;
  }

  const rounds = Array.from({ length: totalRounds }, (_, i) => i + 1);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Auto-fill toolbar */}
        <div className="rounded-md border p-4 space-y-3">
          <p className="text-sm font-medium">{t("autoFill")}</p>
          <div className="flex items-end gap-3 flex-wrap">
            <div className="space-y-1">
              <Label className="text-xs" htmlFor={`${fieldId}-startDate`}>{t("startDate")}</Label>
              <Input
                id={`${fieldId}-startDate`}
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-40"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs" htmlFor={`${fieldId}-startTime`}>{t("startTime")}</Label>
              <Input
                id={`${fieldId}-startTime`}
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-32"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("interval")}</Label>
              <Select value={interval} onValueChange={(v) => { if (v) setInterval(v); }} items={{ "24": t("daily"), "48": t("every2Days"), "168": t("weekly"), custom: t("custom") }}>
                <SelectTrigger className="w-36" aria-label={t("interval")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="24">{t("daily")}</SelectItem>
                  <SelectItem value="48">{t("every2Days")}</SelectItem>
                  <SelectItem value="168">{t("weekly")}</SelectItem>
                  <SelectItem value="custom">{t("custom")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {interval === "custom" && (
              <div className="space-y-1">
                <Label className="text-xs" htmlFor={`${fieldId}-hours`}>{t("hours")}</Label>
                <Input
                  id={`${fieldId}-hours`}
                  type="number"
                  min="1"
                  value={customHours}
                  onChange={(e) => setCustomHours(e.target.value)}
                  className="w-20"
                />
              </div>
            )}
            <Button type="button" variant="outline" size="sm" onClick={handleAutoFill}>
              {t("autoFill")}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={handleClear}>
              {t("clear")}
            </Button>
          </div>
        </div>

        {/* Schedule table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="py-2 text-left font-medium w-24">{tc("round")}</th>
                <th className="py-2 text-left font-medium">{tc("date")}</th>
                <th className="py-2 text-left font-medium">{t("startTime")}</th>
              </tr>
            </thead>
            <tbody>
              {rounds.map((r) => {
                const entry = schedules.get(r);
                return (
                  <tr key={r} className="border-b">
                    <td className="py-2 font-medium">{r}</td>
                    <td className="py-2">
                      <Input
                        type="date"
                        aria-label={t("roundDate", { round: r })}
                        value={entry?.date ?? ""}
                        onChange={(e) => handleDateChange(r, e.target.value)}
                        className="w-44"
                      />
                    </td>
                    <td className="py-2">
                      <Input
                        type="time"
                        aria-label={t("roundTime", { round: r })}
                        value={entry?.time ?? ""}
                        onChange={(e) => handleTimeChange(r, e.target.value)}
                        className="w-32"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <Button type="button" onClick={handleSave} disabled={saving}>
          {saving ? tc("saving") : t("saveSchedule")}
        </Button>
      </CardContent>
    </Card>
  );
}
