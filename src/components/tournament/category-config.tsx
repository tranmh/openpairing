"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveCategoryConfig } from "./category-config-save";
import { validateCategoryItems } from "./category-validate";
import { MAX_GRADE, type CategoryKind } from "@/lib/category/predicate";

type GenderFilter = "F" | "M" | null;

interface CategoryItem {
  /** The stored row: sent back so a rename keeps the category's prizes. */
  id?: string;
  /** The stored category prizes (read only here: the prize tab edits them). */
  prizeAmounts?: number[];
  type: CategoryKind;
  name: string;
  maxValue: number;
  /** Optional inclusive lower bound for RATING / GRADE ranges (null = open-ended). */
  minValue?: number | null;
  priority: number;
  genderFilter?: GenderFilter;
}

/** Row with a stable client-side key. Rows are editable in place, so the
 *  former composite identity (name|genderFilter) would break on rename. */
type EditableItem = CategoryItem & { key: string };

let nextRowKey = 0;
function withKey(item: CategoryItem): EditableItem {
  return { ...item, key: `row-${nextRowKey++}` };
}

interface CategoryConfigProps {
  tournamentId: string;
  tournamentYear: number;
  initialConfig: CategoryItem[];
  /** School tournament: the grade-level card is shown (also whenever grade
   *  categories exist already). */
  schoolTournament?: boolean;
}

const AGE_PRESETS = [
  { name: "U8", age: 8 },
  { name: "U10", age: 10 },
  { name: "U12", age: 12 },
  { name: "U14", age: 14 },
  { name: "U16", age: 16 },
  { name: "U18", age: 18 },
  { name: "U20", age: 20 },
];

const SENIOR_PRESETS = [
  { name: "S50", age: 50 },
  { name: "S65", age: 65 },
];

const RATING_PRESETS = [
  { name: "Under 1200", maxRating: 1200 },
  { name: "Under 1400", maxRating: 1400 },
  { name: "Under 1600", maxRating: 1600 },
  { name: "Under 1800", maxRating: 1800 },
  { name: "Under 2000", maxRating: 2000 },
];

// Sentinel "any rating" cap for gender-only presets like "Women". 9999 sits
// above any plausible rating and signals "no rating bound" to the predicate.
const ANY_RATING_SENTINEL = 9999;

function calcBirthYear(tournamentYear: number, age: number): number {
  // Under-N: born (tournamentYear - age + 1) or later
  return tournamentYear - age + 1;
}

function calcSeniorBirthYear(tournamentYear: number, age: number): number {
  // Senior 50+: born (tournamentYear - age) or earlier
  return tournamentYear - age;
}

/** Native <select> wrapper for an inline gender modifier. Kept native (not
 *  the shadcn Select) so it composes inline with the other compact inputs
 *  in the add-row, and stays keyboard-accessible without extra wiring. */
function GenderSelect({
  value,
  onChange,
  label,
  ariaLabel,
}: {
  value: GenderFilter;
  onChange: (v: GenderFilter) => void;
  label: string;
  ariaLabel?: string;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <select
        aria-label={ariaLabel ?? label}
        value={value ?? ""}
        onChange={(e) => {
          const v = e.target.value;
          onChange(v === "F" || v === "M" ? (v as GenderFilter) : null);
        }}
        className="h-8 w-24 rounded-md border border-input bg-background px-2 text-sm"
      >
        <option value="">—</option>
        <option value="F">♀ F</option>
        <option value="M">♂ M</option>
      </select>
    </div>
  );
}

/** Compact gender select for the editable table cells. */
function InlineGenderSelect({
  item,
  onChange,
  label,
}: {
  item: EditableItem;
  onChange: (key: string, patch: { genderFilter: GenderFilter }) => void;
  label: string;
}) {
  return (
    <select
      aria-label={label}
      value={item.genderFilter ?? ""}
      onChange={(e) => {
        const v = e.target.value;
        onChange(item.key, {
          genderFilter: v === "F" || v === "M" ? (v as GenderFilter) : null,
        });
      }}
      className="h-8 w-16 rounded-md border border-input bg-background px-1 text-sm"
    >
      <option value="">—</option>
      <option value="F">♀</option>
      <option value="M">♂</option>
    </select>
  );
}

export function CategoryConfig({
  tournamentId,
  tournamentYear,
  initialConfig,
  schoolTournament = false,
}: CategoryConfigProps) {
  const t = useTranslations("category");
  const tc = useTranslations("common");
  const [items, setItems] = useState<EditableItem[]>(() => initialConfig.map(withKey));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // Custom add form state
  const [customAgeName, setCustomAgeName] = useState("");
  const [customAgeYear, setCustomAgeYear] = useState("");
  const [customAgeGender, setCustomAgeGender] = useState<GenderFilter>(null);
  const [customSeniorName, setCustomSeniorName] = useState("");
  const [customSeniorYear, setCustomSeniorYear] = useState("");
  const [customRatingName, setCustomRatingName] = useState("");
  const [customRatingMin, setCustomRatingMin] = useState("");
  const [customRatingMax, setCustomRatingMax] = useState("");
  const [customRatingGender, setCustomRatingGender] = useState<GenderFilter>(null);
  // "Women" / gender-only preset row state. Lets arbiters add things like
  // "Frauen ELO < 2000" or pure "Frauen" by leaving rating empty.
  const [womenName, setWomenName] = useState("");
  const [womenMax, setWomenMax] = useState("");
  const [womenGender, setWomenGender] = useState<GenderFilter>("F");
  const [customGradeName, setCustomGradeName] = useState("");
  const [customGradeMin, setCustomGradeMin] = useState("");
  const [customGradeMax, setCustomGradeMax] = useState("");
  const [customGradeGender, setCustomGradeGender] = useState<GenderFilter>(null);

  const ageItems = items.filter((i) => i.type === "AGE");
  const ratingItems = items.filter((i) => i.type === "RATING");
  // Uniqueness keys now include genderFilter so "U18" and "U18 ♀" can
  // coexist as separate rows.
  const ageKeys = new Set(
    ageItems.map((i) => `${i.name}|${i.genderFilter ?? ""}`),
  );
  const seniorItems = items.filter((i) => i.type === "AGE_MIN");
  const ratingKeys = new Set(
    ratingItems.map((i) => `${i.name}|${i.genderFilter ?? ""}`),
  );
  const gradeItems = items.filter((i) => i.type === "GRADE");
  const gradeKeys = new Set(
    gradeItems.map((i) => `${i.name}|${i.genderFilter ?? ""}`),
  );
  const showGrades = schoolTournament || gradeItems.length > 0;

  function addItem(item: Omit<CategoryItem, "priority">) {
    setItems((prev) => {
      const sameType = prev.filter((i) => i.type === item.type);
      const nextPriority =
        sameType.length > 0
          ? Math.max(...sameType.map((i) => i.priority)) + 1
          : 1;
      return [...prev, withKey({ ...item, priority: nextPriority })];
    });
    setSaved(false);
  }

  function updateItem(key: string, patch: Partial<CategoryItem>) {
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
    setSaved(false);
  }

  function removeItem(item: EditableItem) {
    // The category's prizes go with it on the next save (D6.3): say so.
    if (item.prizeAmounts && item.prizeAmounts.length > 0) {
      toast.warning(t("removedWithPrizes", { name: item.name, count: item.prizeAmounts.length }));
    }
    setItems((prev) => {
      const filtered = prev.filter((i) => i.key !== item.key);
      // Re-number priorities per type
      let agePri = 1;
      let ageMinPri = 1;
      let ratingPri = 1;
      let gradePri = 1;
      return filtered.map((i) => ({
        ...i,
        priority:
          i.type === "AGE"
            ? agePri++
            : i.type === "AGE_MIN"
              ? ageMinPri++
              : i.type === "GRADE"
                ? gradePri++
                : ratingPri++,
      }));
    });
    setSaved(false);
  }

  function addCustomAge() {
    const name = customAgeName.trim();
    const year = parseInt(customAgeYear, 10);
    if (!name || isNaN(year)) return;
    const key = `${name}|${customAgeGender ?? ""}`;
    if (ageKeys.has(key)) return;
    addItem({
      type: "AGE",
      name,
      maxValue: year,
      genderFilter: customAgeGender,
    });
    setCustomAgeName("");
    setCustomAgeYear("");
    setCustomAgeGender(null);
  }

  function addCustomSenior() {
    const name = customSeniorName.trim();
    const year = parseInt(customSeniorYear, 10);
    if (!name || isNaN(year)) return;
    if (year < 1920 || year > new Date().getFullYear()) return;
    if (seniorNames.has(name)) return;
    addItem({ type: "AGE_MIN", name, maxValue: year });
    setCustomSeniorName("");
    setCustomSeniorYear("");
  }

  function addCustomRating() {
    const name = customRatingName.trim();
    const max = parseInt(customRatingMax, 10);
    if (!name || isNaN(max)) return;
    // Optional lower bound ("von"). Empty = open-ended below. A min above the
    // max is invalid and the add is rejected (mirrors the Zod refinement).
    const min = customRatingMin.trim() === "" ? null : parseInt(customRatingMin, 10);
    if (min !== null && (isNaN(min) || min > max)) return;
    const key = `${name}|${customRatingGender ?? ""}`;
    if (ratingKeys.has(key)) return;
    addItem({
      type: "RATING",
      name,
      maxValue: max,
      minValue: min,
      genderFilter: customRatingGender,
    });
    setCustomRatingName("");
    setCustomRatingMin("");
    setCustomRatingMax("");
    setCustomRatingGender(null);
  }

  function addCustomGrade() {
    const name = customGradeName.trim();
    const max = parseInt(customGradeMax, 10);
    if (!name || isNaN(max)) return;
    // Optional lower grade. Empty = from grade 1. Out-of-range or inverted
    // bounds are rejected (mirrors the Zod refinement).
    const min = customGradeMin.trim() === "" ? null : parseInt(customGradeMin, 10);
    if (max < 1 || max > MAX_GRADE) return;
    if (min !== null && (isNaN(min) || min < 1 || min > max)) return;
    const key = `${name}|${customGradeGender ?? ""}`;
    if (gradeKeys.has(key)) return;
    addItem({
      type: "GRADE",
      name,
      maxValue: max,
      minValue: min,
      genderFilter: customGradeGender,
    });
    setCustomGradeName("");
    setCustomGradeMin("");
    setCustomGradeMax("");
    setCustomGradeGender(null);
  }

  function addWomenPreset() {
    // One-click "Frauen" preset: type=RATING, maxValue=9999 (no rating cap),
    // genderFilter='F'. Skip if a row with the same name + gender already
    // exists.
    const name = "Frauen";
    if (
      items.some(
        (i) =>
          i.type === "RATING" && i.name === name && i.genderFilter === "F",
      )
    ) {
      return;
    }
    addItem({
      type: "RATING",
      name,
      maxValue: ANY_RATING_SENTINEL,
      genderFilter: "F",
    });
  }

  function addCustomWomen() {
    const name = womenName.trim();
    if (!name) return;
    const max = womenMax.trim() === "" ? ANY_RATING_SENTINEL : parseInt(womenMax, 10);
    if (isNaN(max)) return;
    const key = `${name}|${womenGender ?? ""}`;
    if (ratingKeys.has(key)) return;
    addItem({
      type: "RATING",
      name,
      maxValue: max,
      genderFilter: womenGender,
    });
    setWomenName("");
    setWomenMax("");
    setWomenGender("F");
  }

  async function save() {
    const error = validateCategoryItems(items, new Date().getFullYear());
    if (error) {
      toast.error(
        error.code === "emptyName"
          ? t("errEmptyName")
          : error.code === "minAboveMax"
            ? t("errMinAboveMax", { name: error.name })
            : error.code === "seniorYearOutOfRange"
              ? t("errSeniorYearRange", { name: error.name })
              : error.code === "gradeOutOfRange"
                ? t("errGradeRange", { name: error.name, max: MAX_GRADE })
                : error.code === "duplicateName"
                  ? t("errDuplicateName", { name: error.name })
                  : t("errInvalidValue", { name: error.name }),
      );
      return;
    }
    setSaving(true);
    try {
      const result = await saveCategoryConfig(
        tournamentId,
        // Strip the client-side row keys before hitting the API. The prizes
        // are not sent: the stored ones stay with the row (the prize tab may
        // have changed them since this form was loaded).
        items.map(({ key: _key, prizeAmounts: _prizes, ...item }) => item),
      );
      if (result.ok) {
        // The stored rows with their ids: a rename after this save still
        // keeps the category's prizes.
        if (result.saved.length > 0) {
          setItems(
            result.saved.map((row) =>
              withKey({
                id: row.id,
                prizeAmounts: row.prizeAmounts ?? [],
                type: row.type,
                name: row.name,
                maxValue: row.maxValue,
                minValue: row.minValue ?? null,
                priority: row.priority,
                genderFilter: row.genderFilter ?? null,
              }),
            ),
          );
        }
        setSaved(true);
      } else {
        toast.error(result.message || t("failedToSave"));
      }
    } finally {
      setSaving(false);
    }
  }

  // Filter preset-availability by name only — preset buttons add the default
  // (no gender) variant, so once you've added "U18" without a gender filter,
  // the preset disappears. Users can still add a gender-filtered "U18 ♀" via
  // the custom add-row underneath.
  const ageNames = new Set(ageItems.filter((i) => !i.genderFilter).map((i) => i.name));
  const seniorNames = new Set(seniorItems.filter((i) => !i.genderFilter).map((i) => i.name));
  const ratingNames = new Set(ratingItems.filter((i) => !i.genderFilter).map((i) => i.name));

  return (
    <div className="space-y-6">
      {/* Grade levels (school tournaments): Player.klassenstufe in a range */}
      {showGrades && (
        <Card data-testid="category-grade-card">
          <CardHeader>
            <CardTitle className="text-base">{t("gradeLevels")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">{t("gradeLevelsHint")}</p>

            {gradeItems.length > 0 && (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="px-3 py-2 text-left font-medium">#</th>
                      <th className="px-3 py-2 text-left font-medium">{tc("name")}</th>
                      <th className="px-3 py-2 text-right font-medium">{t("gradeRange")}</th>
                      <th className="px-3 py-2 text-center font-medium" aria-label={t("genderFilter")}>♀/♂</th>
                      <th className="px-3 py-2 text-right font-medium"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {gradeItems.map((item) => (
                      <tr key={item.key} className="border-b">
                        <td className="px-3 py-2">{item.priority}</td>
                        <td className="px-3 py-2">
                          <Input
                            aria-label={tc("name")}
                            value={item.name}
                            onChange={(e) => updateItem(item.key, { name: e.target.value })}
                            className="h-8 w-32"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center justify-end gap-1">
                            <Input
                              type="number"
                              min={1}
                              max={MAX_GRADE}
                              aria-label={t("gradeFrom")}
                              value={item.minValue ?? ""}
                              onChange={(e) =>
                                updateItem(item.key, {
                                  minValue:
                                    e.target.value.trim() === ""
                                      ? null
                                      : parseInt(e.target.value, 10),
                                })
                              }
                              className="h-8 w-16 text-right"
                            />
                            <span aria-hidden="true">–</span>
                            <Input
                              type="number"
                              min={1}
                              max={MAX_GRADE}
                              aria-label={t("gradeTo")}
                              value={Number.isFinite(item.maxValue) ? item.maxValue : ""}
                              onChange={(e) => updateItem(item.key, { maxValue: parseInt(e.target.value, 10) })}
                              className="h-8 w-16 text-right"
                            />
                          </div>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <InlineGenderSelect item={item} onChange={updateItem} label={t("genderFilter")} />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t("removeCategory", { name: item.name })}
                            onClick={() => removeItem(item)}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Custom add */}
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="grade-new-name" className="text-xs">{tc("name")}</Label>
                <Input
                  id="grade-new-name"
                  value={customGradeName}
                  onChange={(e) => setCustomGradeName(e.target.value)}
                  placeholder={t("gradeNamePlaceholder")}
                  className="h-8 w-28"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="grade-new-min" className="text-xs">{t("gradeFrom")}</Label>
                <Input
                  id="grade-new-min"
                  type="number"
                  min={1}
                  max={MAX_GRADE}
                  value={customGradeMin}
                  onChange={(e) => setCustomGradeMin(e.target.value)}
                  placeholder="5"
                  className="h-8 w-20"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="grade-new-max" className="text-xs">{t("gradeTo")}</Label>
                <Input
                  id="grade-new-max"
                  type="number"
                  min={1}
                  max={MAX_GRADE}
                  value={customGradeMax}
                  onChange={(e) => setCustomGradeMax(e.target.value)}
                  placeholder="7"
                  className="h-8 w-20"
                />
              </div>
              <GenderSelect
                label={t("genderFilter")}
                value={customGradeGender}
                onChange={setCustomGradeGender}
              />
              <Button type="button" variant="outline" size="sm" onClick={addCustomGrade}>
                <Plus className="mr-1 h-3 w-3" /> {tc("add")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Age Groups */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("ageGroups")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Preset buttons */}
          <div className="flex flex-wrap gap-2">
            {AGE_PRESETS.filter((p) => !ageNames.has(p.name)).map((preset) => (
              <Button
                key={preset.name}
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  addItem({
                    type: "AGE",
                    name: preset.name,
                    maxValue: calcBirthYear(tournamentYear, preset.age),
                  })
                }
              >
                <Plus className="mr-1 h-3 w-3" />
                {preset.name}
              </Button>
            ))}
          </div>

          {/* Active age groups */}
          {ageItems.length > 0 && (
            <div className="rounded-md border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-3 py-2 text-left font-medium">#</th>
                    <th className="px-3 py-2 text-left font-medium">{tc("name")}</th>
                    <th className="px-3 py-2 text-right font-medium">{t("birthYearGte")}</th>
                    <th className="px-3 py-2 text-center font-medium" aria-label={t("genderFilter")}>♀/♂</th>
                    <th className="px-3 py-2 text-right font-medium"></th>
                  </tr>
                </thead>
                <tbody>
                  {ageItems.map((item) => (
                    <tr key={item.key} className="border-b">
                      <td className="px-3 py-2">{item.priority}</td>
                      <td className="px-3 py-2">
                        <Input
                          aria-label={tc("name")}
                          value={item.name}
                          onChange={(e) => updateItem(item.key, { name: e.target.value })}
                          className="h-8 w-32"
                        />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Input
                          type="number"
                          aria-label={t("birthYearGte")}
                          value={Number.isFinite(item.maxValue) ? item.maxValue : ""}
                          onChange={(e) => updateItem(item.key, { maxValue: parseInt(e.target.value, 10) })}
                          className="h-8 w-24 text-right"
                        />
                      </td>
                      <td className="px-3 py-2 text-center">
                        <InlineGenderSelect item={item} onChange={updateItem} label={t("genderFilter")} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={t("removeCategory", { name: item.name })}
                          onClick={() => removeItem(item)}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Custom add */}
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="cat-age-name" className="text-xs">{tc("name")}</Label>
              <Input
                id="cat-age-name"
                value={customAgeName}
                onChange={(e) => setCustomAgeName(e.target.value)}
                placeholder={t("namePlaceholder")}
                className="h-8 w-28"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cat-age-year" className="text-xs">{t("birthYearGte")}</Label>
              <Input
                id="cat-age-year"
                type="number"
                value={customAgeYear}
                onChange={(e) => setCustomAgeYear(e.target.value)}
                placeholder="e.g. 2001"
                className="h-8 w-28"
              />
            </div>
            <GenderSelect
              label={t("genderFilter")}
              value={customAgeGender}
              onChange={setCustomAgeGender}
            />
            <Button type="button" variant="outline" size="sm" onClick={addCustomAge}>
              <Plus className="mr-1 h-3 w-3" /> {tc("add")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Senior Age Groups */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("seniorAgeGroups")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {SENIOR_PRESETS.filter((p) => !seniorNames.has(p.name)).map((preset) => (
              <Button
                key={preset.name}
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  addItem({
                    type: "AGE_MIN",
                    name: preset.name,
                    maxValue: calcSeniorBirthYear(tournamentYear, preset.age),
                  })
                }
              >
                <Plus className="mr-1 h-3 w-3" />
                {preset.name}
              </Button>
            ))}
          </div>

          {seniorItems.length > 0 && (
            <div className="rounded-md border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-3 py-2 text-left font-medium">#</th>
                    <th className="px-3 py-2 text-left font-medium">{tc("name")}</th>
                    <th className="px-3 py-2 text-right font-medium">{t("birthYearLte")}</th>
                    <th className="px-3 py-2 text-center font-medium" aria-label={t("genderFilter")}>♀/♂</th>
                    <th className="px-3 py-2 text-right font-medium"></th>
                  </tr>
                </thead>
                <tbody>
                  {seniorItems.map((item) => (
                    <tr key={item.key} className="border-b">
                      <td className="px-3 py-2">{item.priority}</td>
                      <td className="px-3 py-2">
                        <Input
                          aria-label={tc("name")}
                          value={item.name}
                          onChange={(e) => updateItem(item.key, { name: e.target.value })}
                          className="h-8 w-32"
                        />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Input
                          type="number"
                          aria-label={t("birthYearLte")}
                          value={Number.isFinite(item.maxValue) ? item.maxValue : ""}
                          onChange={(e) => updateItem(item.key, { maxValue: parseInt(e.target.value, 10) })}
                          className="h-8 w-24 text-right"
                        />
                      </td>
                      <td className="px-3 py-2 text-center">
                        <InlineGenderSelect item={item} onChange={updateItem} label={t("genderFilter")} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={t("removeCategory", { name: item.name })}
                          onClick={() => removeItem(item)}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Custom add */}
          <div className="flex items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="cat-senior-name" className="text-xs">{tc("name")}</Label>
              <Input
                id="cat-senior-name"
                value={customSeniorName}
                onChange={(e) => setCustomSeniorName(e.target.value)}
                placeholder={t("seniorNamePlaceholder")}
                className="h-8 w-28"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cat-senior-year" className="text-xs">{t("birthYearLte")}</Label>
              <Input
                id="cat-senior-year"
                type="number"
                value={customSeniorYear}
                onChange={(e) => setCustomSeniorYear(e.target.value)}
                placeholder="e.g. 1956"
                className="h-8 w-28"
              />
            </div>
            <Button type="button" variant="outline" size="sm" onClick={addCustomSenior}>
              <Plus className="mr-1 h-3 w-3" /> {tc("add")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Rating Categories */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("ratingCategories")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Preset buttons */}
          <div className="flex flex-wrap gap-2">
            {RATING_PRESETS.filter((p) => !ratingNames.has(p.name)).map((preset) => (
              <Button
                key={preset.name}
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  addItem({
                    type: "RATING",
                    name: preset.name,
                    maxValue: preset.maxRating,
                  })
                }
              >
                <Plus className="mr-1 h-3 w-3" />
                {preset.name}
              </Button>
            ))}
          </div>

          {/* Active rating categories */}
          {ratingItems.length > 0 && (
            <div className="rounded-md border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-3 py-2 text-left font-medium">#</th>
                    <th className="px-3 py-2 text-left font-medium">{tc("name")}</th>
                    <th className="px-3 py-2 text-right font-medium">{t("ratingLt")}</th>
                    <th className="px-3 py-2 text-center font-medium" aria-label={t("genderFilter")}>♀/♂</th>
                    <th className="px-3 py-2 text-right font-medium"></th>
                  </tr>
                </thead>
                <tbody>
                  {ratingItems.map((item) => (
                    <tr key={item.key} className="border-b">
                      <td className="px-3 py-2">{item.priority}</td>
                      <td className="px-3 py-2">
                        <Input
                          aria-label={tc("name")}
                          value={item.name}
                          onChange={(e) => updateItem(item.key, { name: e.target.value })}
                          className="h-8 w-36"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-end gap-1">
                          <Input
                            type="number"
                            aria-label={t("ratingFrom")}
                            placeholder={t("ratingFromPlaceholder")}
                            value={item.minValue ?? ""}
                            onChange={(e) =>
                              updateItem(item.key, {
                                minValue:
                                  e.target.value.trim() === ""
                                    ? null
                                    : parseInt(e.target.value, 10),
                              })
                            }
                            className="h-8 w-20 text-right"
                          />
                          <span aria-hidden="true">–</span>
                          <Input
                            type="number"
                            aria-label={t("ratingTo")}
                            value={Number.isFinite(item.maxValue) ? item.maxValue : ""}
                            onChange={(e) => updateItem(item.key, { maxValue: parseInt(e.target.value, 10) })}
                            className="h-8 w-20 text-right"
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2 text-center">
                        <InlineGenderSelect item={item} onChange={updateItem} label={t("genderFilter")} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={t("removeCategory", { name: item.name })}
                          onClick={() => removeItem(item)}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Custom add */}
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="cat-rating-name" className="text-xs">{tc("name")}</Label>
              <Input
                id="cat-rating-name"
                value={customRatingName}
                onChange={(e) => setCustomRatingName(e.target.value)}
                placeholder={t("ratingPlaceholder")}
                className="h-8 w-36"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cat-rating-min" className="text-xs">{t("ratingFrom")}</Label>
              <Input
                id="cat-rating-min"
                type="number"
                value={customRatingMin}
                onChange={(e) => setCustomRatingMin(e.target.value)}
                placeholder={t("ratingFromPlaceholder")}
                className="h-8 w-28"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cat-rating-max" className="text-xs">{t("ratingTo")}</Label>
              <Input
                id="cat-rating-max"
                type="number"
                value={customRatingMax}
                onChange={(e) => setCustomRatingMax(e.target.value)}
                placeholder="e.g. 2200"
                className="h-8 w-28"
              />
            </div>
            <GenderSelect
              label={t("genderFilter")}
              value={customRatingGender}
              onChange={setCustomRatingGender}
            />
            <Button type="button" variant="outline" size="sm" onClick={addCustomRating}>
              <Plus className="mr-1 h-3 w-3" /> {tc("add")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Women / gender-only categories */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("genderCategories")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* One-click "Frauen" preset */}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addWomenPreset}
            >
              <Plus className="mr-1 h-3 w-3" />
              {t("womenPreset")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("genderCategoriesHint")}
          </p>

          {/* Custom gender-filtered row (combine with optional rating cap) */}
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="cat-women-name" className="text-xs">{tc("name")}</Label>
              <Input
                id="cat-women-name"
                value={womenName}
                onChange={(e) => setWomenName(e.target.value)}
                placeholder={t("womenNamePlaceholder")}
                className="h-8 w-36"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cat-women-max" className="text-xs">{t("ratingLtOptional")}</Label>
              <Input
                id="cat-women-max"
                type="number"
                value={womenMax}
                onChange={(e) => setWomenMax(e.target.value)}
                placeholder={t("womenRatingPlaceholder")}
                className="h-8 w-28"
              />
            </div>
            <GenderSelect
              label={t("genderFilter")}
              value={womenGender}
              onChange={setWomenGender}
            />
            <Button type="button" variant="outline" size="sm" onClick={addCustomWomen}>
              <Plus className="mr-1 h-3 w-3" /> {tc("add")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Save */}
      <div className="flex items-center gap-2">
        <Button type="button" onClick={save} disabled={saving || saved}>
          {saving ? tc("saving") : saved ? tc("saved") : t("saveCategories")}
        </Button>
        {saved && (
          <span className="text-sm text-muted-foreground">
            {t("categorySaved")}
          </span>
        )}
      </div>
    </div>
  );
}
