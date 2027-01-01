"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tiebreakName as nameOf } from "@/lib/tiebreak/label-key";
import { TIER1_TIEBREAK_TYPES, TEAM_TIEBREAK_TYPES } from "@/lib/tiebreak/types";
import type { BuchholzParams } from "@/lib/tiebreak/types";
import { hasLeagueTableZones, isTeamTournament } from "@/lib/tournament-types";
import {
  LEAGUE_TIEBREAK_PRESET_IDS,
  matchingTiebreakPreset,
  presetTiebreakConfig,
  type LeagueTiebreakPresetId,
} from "@/lib/league/tiebreak-presets";
import { saveTiebreakConfig } from "./tiebreak-config-save";

interface TiebreakConfigItem {
  type: string;
  priority: number;
  parameters?: Record<string, unknown>;
}

interface TiebreakConfigProps {
  tournamentId: string;
  initialConfig: TiebreakConfigItem[];
  tournamentType?: string;
}

const DEFAULT_BUCHHOLZ_PARAMS: BuchholzParams = {
  cutBest: 0,
  cutWorst: 0,
  unplayedAs: "opponent_score",
};

function SortableItem({
  config,
  onRemove,
  onUpdateParams,
}: {
  config: TiebreakConfigItem;
  onRemove: (type: string) => void;
  onUpdateParams: (type: string, params: Record<string, unknown>) => void;
}) {
  const t = useTranslations("tiebreak");
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: config.type });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const tiebreakName = nameOf({ type: config.type, abbreviation: config.type }, (key) => t(`labels.${key}`));
  const fieldId = useId();
  const isBuchholz =
    config.type === "BUCHHOLZ" || config.type === "BUCHHOLZ_CUT1";
  const buchholzParams: BuchholzParams = {
    ...DEFAULT_BUCHHOLZ_PARAMS,
    ...(config.parameters as Partial<BuchholzParams>),
  };
  // Team leagues (finding F5, league WTO port): without a parameter the
  // Berlin count of the tied teams' direct matches (SVW WTO § 15 (2));
  // `allMatches` sums it over every match.
  const isTeamBerlin = config.type === "TEAM_BERLIN";
  const allMatches = config.parameters?.allMatches === true;

  return (
    <div ref={setNodeRef} style={style}>
      <div className="flex items-center gap-2 rounded-md border bg-background p-2">
        <button
          type="button"
          className="cursor-grab touch-none text-muted-foreground"
          {...attributes}
          {...listeners}
          aria-label={t("moveTiebreak", { name: tiebreakName })}
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <div className="flex-1">
          <span className="text-sm font-medium">
            {config.priority}. {tiebreakName}
          </span>
          {t.has(`descriptions.${config.type}`) && (
            <p className="text-xs leading-snug text-muted-foreground">
              {t(`descriptions.${config.type}`)}
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t("removeTiebreak", { name: tiebreakName })}
          title={t("removeTiebreak", { name: tiebreakName })}
          onClick={() => onRemove(config.type)}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      {isTeamBerlin && (
        <div className="ml-8 mt-2 rounded border bg-muted/50 p-2">
          <label className="flex items-center gap-2 text-xs" htmlFor={`${fieldId}-allMatches`}>
            <input
              id={`${fieldId}-allMatches`}
              type="checkbox"
              checked={allMatches}
              onChange={(e) => onUpdateParams(config.type, e.target.checked ? { allMatches: true } : {})}
              data-testid="team-berlin-all-matches"
            />
            {t("berlinAllMatches")}
          </label>
          <p className="mt-1 text-[0.6875rem] leading-snug text-muted-foreground">{t("berlinAllMatchesHelp")}</p>
        </div>
      )}

      {isBuchholz && (
        <div className="ml-8 mt-2 grid grid-cols-3 gap-2 rounded border bg-muted/50 p-2">
          <div>
            <Label className="text-xs" htmlFor={`${fieldId}-cutBest`}>{t("cutBest")}</Label>
            <Input
              id={`${fieldId}-cutBest`}
              type="number"
              min={0}
              value={buchholzParams.cutBest}
              onChange={(e) =>
                onUpdateParams(config.type, {
                  ...buchholzParams,
                  cutBest: parseInt(e.target.value, 10) || 0,
                })
              }
              className="h-8"
            />
            <p className="mt-1 text-[0.6875rem] leading-snug text-muted-foreground">
              {t("cutBestHelp")}
            </p>
          </div>
          <div>
            <Label className="text-xs" htmlFor={`${fieldId}-cutWorst`}>{t("cutWorst")}</Label>
            <Input
              id={`${fieldId}-cutWorst`}
              type="number"
              min={0}
              value={buchholzParams.cutWorst}
              onChange={(e) =>
                onUpdateParams(config.type, {
                  ...buchholzParams,
                  cutWorst: parseInt(e.target.value, 10) || 0,
                })
              }
              className="h-8"
            />
            <p className="mt-1 text-[0.6875rem] leading-snug text-muted-foreground">
              {t("cutWorstHelp")}
            </p>
          </div>
          <div>
            <Label className="text-xs" htmlFor={`${fieldId}-unplayedAs`}>{t("unplayedAs")}</Label>
            <select
              id={`${fieldId}-unplayedAs`}
              value={buchholzParams.unplayedAs}
              onChange={(e) =>
                onUpdateParams(config.type, {
                  ...buchholzParams,
                  unplayedAs: e.target.value,
                })
              }
              className="h-8 w-full rounded-md border bg-background px-2 text-xs"
            >
              <option value="opponent_score">{t("opponentScore")}</option>
              <option value="own_score">{t("ownScore")}</option>
              <option value="fixed">{t("fixedValue")}</option>
            </select>
            <p className="mt-1 text-[0.6875rem] leading-snug text-muted-foreground">
              {t("unplayedAsHelp")}
            </p>
          </div>
          {buchholzParams.unplayedAs === "fixed" && (
            <div>
              <Label className="text-xs" htmlFor={`${fieldId}-fixedValue`}>{t("fixedValue")}</Label>
              <Input
                id={`${fieldId}-fixedValue`}
                type="number"
                step={0.5}
                min={0}
                value={buchholzParams.fixedValue ?? 0}
                onChange={(e) =>
                  onUpdateParams(config.type, {
                    ...buchholzParams,
                    fixedValue: parseFloat(e.target.value) || 0,
                  })
                }
                className="h-8"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function TiebreakConfig({
  tournamentId,
  initialConfig,
  tournamentType,
}: TiebreakConfigProps) {
  const t = useTranslations("tiebreak");
  const tc = useTranslations("common");
  const [active, setActive] = useState<TiebreakConfigItem[]>(initialConfig);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const isTeam = tournamentType ? isTeamTournament(tournamentType) : false;
  const allTypes = isTeam ? TEAM_TIEBREAK_TYPES : TIER1_TIEBREAK_TYPES;
  const activeTypes = new Set(active.map((c) => c.type));
  const available = allTypes.filter((t) => !activeTypes.has(t));

  const addTiebreak = (type: string) => {
    const defaultParams =
      type === "BUCHHOLZ_CUT1" ? { cutWorst: 1 } : undefined;
    setActive((prev) => [
      ...prev,
      {
        type,
        priority: prev.length + 1,
        parameters: defaultParams,
      },
    ]);
    setSaved(false);
  };

  const removeTiebreak = (type: string) => {
    setActive((prev) =>
      prev
        .filter((c) => c.type !== type)
        .map((c, i) => ({ ...c, priority: i + 1 })),
    );
    setSaved(false);
  };

  const updateParams = (type: string, params: Record<string, unknown>) => {
    setActive((prev) =>
      prev.map((c) => (c.type === type ? { ...c, parameters: params } : c)),
    );
    setSaved(false);
  };

  // League presets (team leagues): replace the whole order in one click.
  const applyPreset = (id: LeagueTiebreakPresetId) => {
    setActive(presetTiebreakConfig(id));
    setSaved(false);
  };
  // A league table's orders: a team Swiss / round robin, not a team knockout (a cup).
  const offersPresets = tournamentType ? hasLeagueTableZones(tournamentType) : false;
  const currentPreset = offersPresets ? matchingTiebreakPreset(active) : null;

  const handleDragEnd = (event: DragEndEvent) => {
    const { active: dragActive, over } = event;
    if (!over || dragActive.id === over.id) return;

    setActive((prev) => {
      const oldIndex = prev.findIndex((c) => c.type === dragActive.id);
      const newIndex = prev.findIndex((c) => c.type === over.id);
      const reordered = arrayMove(prev, oldIndex, newIndex);
      return reordered.map((c, i) => ({ ...c, priority: i + 1 }));
    });
    setSaved(false);
  };

  const save = async () => {
    setSaving(true);
    try {
      const result = await saveTiebreakConfig(tournamentId, active);
      if (result.ok) {
        setSaved(true);
      } else {
        toast.error(result.message || t("failedToSave"));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    {offersPresets && (
      <div className="mb-4 rounded-md border p-3" data-testid="tiebreak-presets">
        <div className="text-sm font-medium">{t("presets.title")}</div>
        <p className="mb-2 text-xs text-muted-foreground">{t("presets.help")}</p>
        <div className="flex flex-wrap gap-2">
          {LEAGUE_TIEBREAK_PRESET_IDS.map((id) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant={currentPreset === id ? "default" : "outline"}
              aria-pressed={currentPreset === id}
              onClick={() => applyPreset(id)}
              title={t(`presets.${id}.help`)}
              data-testid={`tiebreak-preset-${id}`}
            >
              {t(`presets.${id}.label`)}
            </Button>
          ))}
        </div>
      </div>
    )}
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {/* Available panel */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("available")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1">
          {available.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t("allActive")}
            </p>
          )}
          {available.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => addTiebreak(type)}
              className="flex w-full items-start gap-2 rounded-md border p-2 text-left text-sm hover:bg-accent"
            >
              <Plus className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="flex flex-col">
                <span className="font-medium">{nameOf({ type, abbreviation: type }, (key) => t(`labels.${key}`))}</span>
                {t.has(`descriptions.${type}`) && (
                  <span className="text-xs leading-snug text-muted-foreground">
                    {t(`descriptions.${type}`)}
                  </span>
                )}
              </div>
            </button>
          ))}
        </CardContent>
      </Card>

      {/* Active panel */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("active")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {active.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t("noneConfigured")}
            </p>
          )}
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={active.map((c) => c.type)}
              strategy={verticalListSortingStrategy}
            >
              {active.map((config) => (
                <SortableItem
                  key={config.type}
                  config={config}
                  onRemove={removeTiebreak}
                  onUpdateParams={updateParams}
                />
              ))}
            </SortableContext>
          </DndContext>

          <div className="flex items-center gap-2 pt-2">
            <Button onClick={save} disabled={saving || saved}>
              {saving ? tc("saving") : saved ? tc("saved") : t("saveTiebreaks")}
            </Button>
            {saved && (
              <span className="text-sm text-muted-foreground">
                {t("configSaved")}
              </span>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
    </>
  );
}
