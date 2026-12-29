"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";

interface EventMember {
  id: string;
  name: string;
  publicSlug: string | null;
  type: string;
  status: string;
}

interface EligibleTournament {
  id: string;
  name: string;
}

interface Props {
  eventId: string;
  members: EventMember[];
}

export function EventMembersSection({ eventId, members }: Props) {
  const router = useRouter();
  const t = useTranslations("event");
  const [eligible, setEligible] = useState<EligibleTournament[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<Array<{ id: string; name: string }>>(`/api/events/${eventId}/eligible-tournaments`, {
      errorBody: "skip",
    })
      .then((r) => (r.ok ? r.data : []))
      .then((rows: Array<{ id: string; name: string }>) => {
        if (!Array.isArray(rows)) {
          setEligible([]);
          return;
        }
        const taken = new Set(members.map((m) => m.id));
        setEligible(rows.filter((t) => !taken.has(t.id)));
      })
      .catch(() => setEligible([]));
  }, [eventId, members]);

  async function attach() {
    if (!selected) return;
    setBusy(true);
    try {
      const r = await apiFetch(`/api/tournaments/${selected}/event`, {
        method: "PUT",
        body: { eventId },
        parse: "none",
        errorBody: "lenient",
      });
      if (!r.ok) {
        toast.error(r.error || t("saveFailed"));
        setBusy(false);
        return;
      }
      setSelected("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function detach(tournamentId: string) {
    setBusy(true);
    try {
      const r = await apiFetch(`/api/tournaments/${tournamentId}/event`, {
        method: "PUT",
        body: { eventId: null },
        parse: "none",
        errorBody: "lenient",
      });
      if (!r.ok) {
        toast.error(r.error || t("saveFailed"));
        setBusy(false);
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("members.title")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {members.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("members.empty")}</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {members.map((m) => (
              <li
                key={m.id}
                className="flex items-center justify-between gap-3 p-3"
              >
                <div className="min-w-0">
                  <Link
                    href={`/tournaments/${m.id}`}
                    className="block truncate text-sm font-medium hover:underline"
                  >
                    {m.name}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {m.type} · {m.status}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => detach(m.id)}
                >
                  {t("members.detach")}
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex gap-2">
          <select
            className="flex h-9 flex-1 rounded-md border border-input bg-background px-3 py-1 text-sm"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">
              {eligible.length === 0
                ? t("members.noEligible")
                : t("members.attach")}
            </option>
            {eligible.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.name}
              </option>
            ))}
          </select>
          <Button
            type="button"
            disabled={busy || !selected}
            onClick={attach}
          >
            {t("members.attachAction")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
