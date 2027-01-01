"use client";

import { useEffect, useState, useCallback, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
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
import { GripVertical, Plus, Trash2, RotateCcw } from "lucide-react";

import { getAllColumns } from "@/lib/reports/layout";
import type { ReportLayoutConfig } from "@/lib/reports/layout";
import type { LayoutColumn } from "@/lib/reports/column-defaults";
import { apiFetch } from "@/lib/client/api-fetch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetFooter,
} from "@/components/ui/sheet";
import { useTranslations } from "next-intl";

interface LayoutConfigSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tournamentId: string;
  reportType: string;
}

// --- SortableColumn sub-component ---

function SortableColumn({
  col,
  onToggle,
  onRename,
}: {
  col: LayoutColumn;
  onToggle: () => void;
  onRename: (label: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: col.key });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center gap-2 rounded-md border bg-background px-2 py-1.5"
    >
      <button
        type="button"
        className="cursor-grab touch-none text-muted-foreground"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <Checkbox checked={col.visible} onCheckedChange={onToggle} />
      <Input
        value={col.label}
        onChange={(e) => onRename(e.target.value)}
        className="h-7 flex-1 text-sm"
      />
      <span className="shrink-0 text-xs text-muted-foreground">{col.key}</span>
    </div>
  );
}

// --- Main component ---

export function LayoutConfigSheet({
  open,
  onOpenChange,
  tournamentId,
  reportType,
}: LayoutConfigSheetProps) {
  const router = useRouter();
  const t = useTranslations("layoutConfig");
  const tc = useTranslations("common");

  const FONT_OPTIONS = [
    { value: "sans-serif", label: t("sansSerif") },
    { value: "serif", label: t("serif") },
    { value: "monospace", label: t("monospace") },
    { value: "Arial, sans-serif", label: t("arial") },
    { value: "'Times New Roman', serif", label: t("timesNewRoman") },
    { value: "'Courier New', monospace", label: t("courierNew") },
  ];

  // Layouts fetched from API
  const [layouts, setLayouts] = useState<ReportLayoutConfig[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Column state
  const [columns, setColumns] = useState<LayoutColumn[]>([]);

  // Print settings
  const [fontSize, setFontSize] = useState(12);
  const [fontFamily, setFontFamily] = useState("sans-serif");
  const [linesPerPage, setLinesPerPage] = useState(40);

  // UI state
  const [saving, setSaving] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  // Load defaults for this report type
  const loadDefaults = useCallback(() => {
    setColumns(getAllColumns(null, reportType));
    setFontSize(12);
    setFontFamily("sans-serif");
    setLinesPerPage(40);
  }, [reportType]);

  // Apply a layout to the UI state
  const applyLayout = useCallback(
    (layout: ReportLayoutConfig) => {
      setSelectedId(layout.id);
      setColumns(getAllColumns(layout.columns, reportType));
      setFontSize(layout.fontSize);
      setFontFamily(layout.fontFamily);
      setLinesPerPage(layout.linesPerPage);
    },
    [reportType],
  );

  // Fetch layouts when sheet opens
  useEffect(() => {
    if (!open) return;

    async function fetchLayouts() {
      try {
        const res = await apiFetch<ReportLayoutConfig[]>(
          `/api/tournaments/${tournamentId}/report-layouts?reportType=${reportType}`,
          { errorBody: "skip" },
        );
        if (!res.ok) throw new Error("Failed to fetch layouts");
        const data: ReportLayoutConfig[] = res.data;
        setLayouts(data);

        const defaultLayout = data.find((l) => l.isDefault) ?? data[0];
        if (defaultLayout) {
          applyLayout(defaultLayout);
        } else {
          setSelectedId(null);
          loadDefaults();
        }
      } catch {
        setLayouts([]);
        setSelectedId(null);
        loadDefaults();
      }
    }

    fetchLayouts();
  }, [open, tournamentId, reportType, applyLayout, loadDefaults]);

  // When user picks a different layout in the dropdown
  function handleSelectLayout(value: string | null) {
    if (!value) return;
    const layout = layouts.find((l) => l.id === value);
    if (layout) applyLayout(layout);
  }

  // Create new layout
  async function handleNew() {
    const name = prompt(t("layoutNamePrompt"));
    if (!name?.trim()) return;

    const defaultCols = getAllColumns(null, reportType);
    const res = await apiFetch<ReportLayoutConfig>(
      `/api/tournaments/${tournamentId}/report-layouts`,
      {
        method: "POST",
        body: {
          name: name.trim(),
          reportType,
          columns: defaultCols,
          fontSize: "0.75rem",
          fontFamily: "sans-serif",
          linesPerPage: 40,
          isDefault: true,
        },
        errorBody: "skip",
      },
    );

    if (!res.ok) return;
    const created: ReportLayoutConfig = res.data;
    setLayouts((prev) =>
      prev.map((l) => ({ ...l, isDefault: false })).concat(created),
    );
    applyLayout(created);
    router.refresh();
  }

  // Delete selected layout
  async function handleDelete() {
    if (!selectedId) return;
    const layout = layouts.find((l) => l.id === selectedId);
    if (!layout) return;
    if (!confirm(t("deleteLayoutConfirm", { name: layout.name }))) return;

    const res = await apiFetch(
      `/api/tournaments/${tournamentId}/report-layouts/${selectedId}`,
      { method: "DELETE", parse: "none", errorBody: "skip" },
    );
    if (!res.ok) return;

    const remaining = layouts.filter((l) => l.id !== selectedId);
    setLayouts(remaining);

    if (remaining.length > 0) {
      applyLayout(remaining[0]);
    } else {
      setSelectedId(null);
      loadDefaults();
    }
    router.refresh();
  }

  // Save current config
  async function handleSave() {
    if (!selectedId) return;
    setSaving(true);
    try {
      const res = await apiFetch<ReportLayoutConfig>(
        `/api/tournaments/${tournamentId}/report-layouts/${selectedId}`,
        {
          method: "PATCH",
          body: {
            columns,
            fontSize,
            fontFamily,
            linesPerPage,
            isDefault: true,
          },
          errorBody: "skip",
        },
      );

      if (!res.ok) return;
      const updated: ReportLayoutConfig = res.data;
      setLayouts((prev) =>
        prev.map((l) =>
          l.id === updated.id ? updated : { ...l, isDefault: false },
        ),
      );
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  // Reset to defaults (doesn't save)
  function handleReset() {
    loadDefaults();
  }

  // Column operations
  function toggleColumn(key: string) {
    setColumns((prev) =>
      prev.map((c) => (c.key === key ? { ...c, visible: !c.visible } : c)),
    );
  }

  function renameColumn(key: string, label: string) {
    setColumns((prev) =>
      prev.map((c) => (c.key === key ? { ...c, label } : c)),
    );
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    setColumns((prev) => {
      const oldIndex = prev.findIndex((c) => c.key === active.id);
      const newIndex = prev.findIndex((c) => c.key === over.id);
      return arrayMove(prev, oldIndex, newIndex);
    });
  }

  // Named handler (not an inline closure on <Input>): the inline form made the
  // React Compiler treat setLinesPerPage as a reactive value and bail out of
  // the loadDefaults/applyLayout memoization (preserve-manual-memoization).
  function handleLinesPerPageChange(e: ChangeEvent<HTMLInputElement>) {
    setLinesPerPage(Math.max(10, Math.min(200, Number(e.target.value) || 40)));
  }

  // Split columns into visible and hidden for display
  const visibleCols = columns.filter((c) => c.visible);
  const hiddenCols = columns.filter((c) => !c.visible);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="sm:max-w-md overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{t("title")}</SheetTitle>
          <SheetDescription>
            {t("description")}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-6 px-4">
          {/* Definition selector */}
          <div className="space-y-2">
            <Label>{t("layoutTab")}</Label>
            <div className="flex items-center gap-2">
              {layouts.length > 0 ? (
                <Select
                  value={selectedId ?? undefined}
                  onValueChange={handleSelectLayout}
                  items={Object.fromEntries(layouts.map((l) => [l.id, l.name]))}
                >
                  <SelectTrigger aria-label={t("layoutTab")} className="flex-1">
                    <SelectValue placeholder={t("selectLayout")} />
                  </SelectTrigger>
                  <SelectContent>
                    {layouts.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <span className="flex-1 text-sm text-muted-foreground">
                  {t("noSavedLayouts")}
                </span>
              )}
              <Button variant="outline" size="sm" onClick={handleNew}>
                <Plus className="h-4 w-4" />
                {t("new")}
              </Button>
              {selectedId && (
                <Button
                  variant="destructive"
                  size="icon-sm"
                  onClick={handleDelete}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          {/* Columns */}
          <div className="space-y-2">
            <Label>{t("columnsTab")}</Label>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={columns.map((c) => c.key)}
                strategy={verticalListSortingStrategy}
              >
                <div className="space-y-1">
                  {visibleCols.map((col) => (
                    <SortableColumn
                      key={col.key}
                      col={col}
                      onToggle={() => toggleColumn(col.key)}
                      onRename={(label) => renameColumn(col.key, label)}
                    />
                  ))}
                </div>

                {hiddenCols.length > 0 && (
                  <>
                    <div className="my-2 border-t border-dashed border-muted-foreground/30" />
                    <div className="space-y-1">
                      {hiddenCols.map((col) => (
                        <SortableColumn
                          key={col.key}
                          col={col}
                          onToggle={() => toggleColumn(col.key)}
                          onRename={(label) => renameColumn(col.key, label)}
                        />
                      ))}
                    </div>
                  </>
                )}
              </SortableContext>
            </DndContext>
          </div>

          {/* Print settings */}
          <div className="space-y-3">
            <Label>{t("printSettings")}</Label>

            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                {t("fontSize", { size: fontSize })}
              </Label>
              <input
                type="range"
                min={6}
                max={24}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                {t("fontFamily")}
              </Label>
              <Select value={fontFamily} onValueChange={(v) => { if (v) setFontFamily(v); }} items={Object.fromEntries(FONT_OPTIONS.map((opt) => [opt.value, opt.label]))}>
                <SelectTrigger aria-label={t("fontFamily")} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FONT_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                {t("linesPerPage")}
              </Label>
              <Input
                type="number"
                min={10}
                max={200}
                value={linesPerPage}
                onChange={handleLinesPerPageChange}
                className="w-24"
              />
            </div>
          </div>
        </div>

        <SheetFooter>
          <div className="flex w-full items-center gap-2">
            <Button onClick={handleSave} disabled={saving || !selectedId}>
              {saving ? tc("saving") : tc("save")}
            </Button>
            <Button variant="outline" onClick={handleReset}>
              <RotateCcw className="h-4 w-4" />
              {tc("reset")}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
