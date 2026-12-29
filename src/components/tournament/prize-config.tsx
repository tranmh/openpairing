"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2 } from "lucide-react";
import {
  formatCategoryAmounts,
  parseCategoryAmounts,
  savePrizeConfig,
  type CategoryPrizeRow,
} from "./prize-config-save";
import { apiFetch } from "@/lib/client/api-fetch";
import { PRIZE_AMOUNT_MAX, PRIZE_LIST_MAX } from "@/lib/validations/prize";

interface PrizeRow {
  place: number;
  amount: number;
}

interface PrizeConfigProps {
  tournamentId: string;
  prizeCurrency: string;
  prizeSplitMethod: string;
  onCurrencyChange: (value: string) => void;
  onSplitMethodChange: (value: string) => void;
  /** D6.3: NONE | ALLOWED. */
  prizeDoublePrizes: string;
  /** D6.2: CENT | WHOLE. */
  prizeRounding: string;
  onDoublePrizesChange: (value: string) => void;
  onRoundingChange: (value: string) => void;
  /** A team tournament awards no category prize (the section says so). */
  isTeam?: boolean;
}

/** A category of the tournament with its prizes as typed ("100; 50"). */
interface CategoryPrizeText {
  id: string;
  name: string;
  text: string;
}

const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "PLN", "CZK", "HUF", "RSD", "HRK", "BAM"];

async function fetchPrizes(tournamentId: string): Promise<PrizeRow[] | null> {
  const res = await apiFetch<{ place: number; amount: number }[]>(`/api/tournaments/${tournamentId}/prizes`, {
    errorBody: "skip",
  });
  if (!res.ok) return null;
  const data: { place: number; amount: number }[] = res.data;
  return data.map((p) => ({ place: p.place, amount: p.amount }));
}

async function fetchCategoryPrizes(tournamentId: string): Promise<CategoryPrizeText[] | null> {
  const res = await apiFetch<{ id: string; name: string; prizeAmounts?: number[] | null }[]>(
    `/api/tournaments/${tournamentId}/categories`,
    { errorBody: "skip" },
  );
  if (!res.ok) return null;
  return res.data.map((c) => ({ id: c.id, name: c.name, text: formatCategoryAmounts(c.prizeAmounts ?? []) }));
}

export function PrizeConfig({
  tournamentId,
  prizeCurrency,
  prizeSplitMethod,
  onCurrencyChange,
  onSplitMethodChange,
  prizeDoublePrizes,
  prizeRounding,
  onDoublePrizesChange,
  onRoundingChange,
  isTeam = false,
}: PrizeConfigProps) {
  const t = useTranslations("prize");
  const tc = useTranslations("common");
  const [prizes, setPrizes] = useState<PrizeRow[]>([]);
  const [categories, setCategories] = useState<CategoryPrizeText[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchPrizes(tournamentId).then((rows) => {
      if (!cancelled && rows) setPrizes(rows);
    });
    fetchCategoryPrizes(tournamentId).then((rows) => {
      if (!cancelled && rows) setCategories(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [tournamentId]);

  function updateCategoryText(index: number, text: string) {
    const updated = [...categories];
    updated[index] = { ...updated[index], text };
    setCategories(updated);
  }

  /** The typed category prizes, or null (and a toast) when one is not valid. */
  function categoryPrizeRows(): CategoryPrizeRow[] | null {
    const rows: CategoryPrizeRow[] = [];
    for (const category of categories) {
      const amounts = parseCategoryAmounts(category.text);
      if (amounts === null) {
        toast.error(t("categoryAmountsInvalid", { category: category.name }));
        return null;
      }
      rows.push({ categoryId: category.id, amounts });
    }
    return rows;
  }

  function addRow() {
    const nextPlace = prizes.length > 0 ? Math.max(...prizes.map((p) => p.place)) + 1 : 1;
    setPrizes([...prizes, { place: nextPlace, amount: 0 }]);
  }

  function removeRow(index: number) {
    setPrizes(prizes.filter((_, i) => i !== index));
  }

  function updateRow(index: number, field: "place" | "amount", value: number) {
    const updated = [...prizes];
    updated[index] = { ...updated[index], [field]: value };
    setPrizes(updated);
  }

  async function savePrizes() {
    const categoryPrizes = categoryPrizeRows();
    if (categoryPrizes === null) return;
    setSaving(true);
    try {
      const result = await savePrizeConfig(tournamentId, prizes, undefined, categoryPrizes);
      if (result.ok) {
        setPrizes(result.data);
      } else {
        toast.error(result.message || t("failedToSave"));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-4 items-end">
        <div>
          <label className="text-sm font-medium">{t("currency")}</label>
          <Select value={prizeCurrency} onValueChange={(v) => { if (v) onCurrencyChange(v); }}>
            <SelectTrigger className="w-[120px]" aria-label={t("currency")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map((c) => (
                <SelectItem key={c} value={c}>{c}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-sm font-medium">{t("splitMethod")}</label>
          <Select value={prizeSplitMethod} onValueChange={(v) => { if (v) onSplitMethodChange(v); }} items={{ HORT: t("hortSystem"), NO_SPLIT: t("noSplit"), EQUAL_SPLIT: t("equalSplit") }}>
            <SelectTrigger className="w-[180px]" aria-label={t("splitMethod")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="HORT">{t("hortSystem")}</SelectItem>
              <SelectItem value="NO_SPLIT">{t("noSplit")}</SelectItem>
              <SelectItem value="EQUAL_SPLIT">{t("equalSplit")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-sm font-medium">{t("rounding")}</label>
          <Select value={prizeRounding} onValueChange={(v) => { if (v) onRoundingChange(v); }} items={{ CENT: t("roundingCent"), WHOLE: t("roundingWhole") }}>
            <SelectTrigger className="w-[180px]" aria-label={t("rounding")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="CENT">{t("roundingCent")}</SelectItem>
              <SelectItem value="WHOLE">{t("roundingWhole")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-sm font-medium">{t("doublePrizes")}</label>
          <Select value={prizeDoublePrizes} onValueChange={(v) => { if (v) onDoublePrizesChange(v); }} items={{ NONE: t("doublePrizesNone"), ALLOWED: t("doublePrizesAllowed") }}>
            <SelectTrigger className="w-[260px]" aria-label={t("doublePrizes")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE">{t("doublePrizesNone")}</SelectItem>
              <SelectItem value="ALLOWED">{t("doublePrizesAllowed")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <ul className="text-xs text-muted-foreground space-y-1 list-disc ps-4">
        <li>{t("splitMethodHelp")}</li>
        <li>{t("roundingHelp")}</li>
        <li>{t("doublePrizesHelp")}</li>
      </ul>

      <h3 className="text-sm font-semibold">{t("placePrizes")}</h3>
      {prizes.length === 0 && <p className="text-sm text-muted-foreground">{t("noPlacePrizes")}</p>}

      <div className="rounded-md border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-3 py-2 text-left font-medium w-24">{t("place")}</th>
              <th className="px-3 py-2 text-left font-medium">{t("amount", { currency: prizeCurrency })}</th>
              <th className="px-3 py-2 w-12" />
            </tr>
          </thead>
          <tbody>
            {prizes.map((row, idx) => (
              <tr key={idx} className="border-b">
                <td className="px-3 py-2">
                  <Input
                    type="number"
                    min={1}
                    max={PRIZE_LIST_MAX}
                    value={row.place}
                    onChange={(e) => updateRow(idx, "place", parseInt(e.target.value) || 1)}
                    className="w-20"
                  />
                </td>
                <td className="px-3 py-2">
                  <Input
                    type="number"
                    min={0}
                    max={PRIZE_AMOUNT_MAX}
                    step={0.01}
                    value={row.amount}
                    onChange={(e) => updateRow(idx, "amount", parseFloat(e.target.value) || 0)}
                    className="w-32"
                  />
                </td>
                <td className="px-3 py-2">
                  <Button variant="ghost" size="sm" onClick={() => removeRow(idx)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={addRow} disabled={prizes.length >= PRIZE_LIST_MAX}>
          <Plus className="mr-2 h-4 w-4" />
          {t("addPrize")}
        </Button>
      </div>

      <section className="space-y-2" aria-labelledby="prize-config-categories">
        <h3 id="prize-config-categories" className="text-sm font-semibold">{t("categoryPrizes")}</h3>
        <p className="text-xs text-muted-foreground">{isTeam ? t("categoryPrizesTeam") : t("categoryPrizesHelp")}</p>
        {categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noCategories")}</p>
        ) : (
          <div className="rounded-md border">
            <table className="w-full text-sm">
              <tbody>
                {categories.map((category, idx) => (
                  <tr key={category.id} className="border-b">
                    <td className="px-3 py-2 font-medium">{category.name}</td>
                    <td className="px-3 py-2">
                      <Input
                        value={category.text}
                        onChange={(e) => updateCategoryText(idx, e.target.value)}
                        placeholder={t("categoryAmountsPlaceholder")}
                        aria-label={`${category.name}: ${t("categoryAmounts", { currency: prizeCurrency })}`}
                        className="w-56"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="flex gap-2">
        <Button size="sm" onClick={savePrizes} disabled={saving}>
          {saving ? tc("saving") : t("savePrizes")}
        </Button>
      </div>
    </div>
  );
}
