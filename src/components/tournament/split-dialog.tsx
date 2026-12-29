"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Split } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

interface SplitDialogProps {
  tournamentId: string;
  hasCategories: boolean;
  hasGroups: boolean;
}

export function SplitDialog({ tournamentId, hasCategories, hasGroups }: SplitDialogProps) {
  const tt = useTranslations("tournament");
  const tc = useTranslations("common");
  const [splitBy, setSplitBy] = useState<string>(hasGroups ? "group" : "category");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  if (!hasCategories && !hasGroups) return null;

  async function handleSplit() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/tournaments/${tournamentId}/split`, {
        method: "POST",
        body: { splitBy },
        parse: "none",
        errorBody: "strict",
      });
      if (res.ok) {
        router.push("/tournaments");
        router.refresh();
      } else {
        setError(res.error || tc("actionFailed"));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={<Button variant="outline" />}
      >
        <Split className="mr-2 h-4 w-4" />
        {tt("splitTournament")}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tt("splitTournament")}</AlertDialogTitle>
          <AlertDialogDescription>
            {tt("splitDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="py-4">
          <label className="text-sm font-medium">{tt("splitBy")}</label>
          <Select value={splitBy} onValueChange={(v) => v && setSplitBy(v)} items={{ ...(hasGroups && { group: tt("playerGroup") }), ...(hasCategories && { category: tt("categoryConfig") }) }}>
            <SelectTrigger className="w-full mt-1" aria-label={tt("splitBy")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {hasGroups && <SelectItem value="group">{tt("playerGroup")}</SelectItem>}
              {hasCategories && <SelectItem value="category">{tt("categoryConfig")}</SelectItem>}
            </SelectContent>
          </Select>
        </div>

        {error && (
          <p className="text-sm text-destructive">{error}</p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={handleSplit} disabled={loading}>
            {loading ? tt("splitting") : tt("split")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
