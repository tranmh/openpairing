"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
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
import { GripVertical, Shuffle, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { standardBracketSeeding } from "@/lib/knockout";
import { apiFetch } from "@/lib/client/api-fetch";

export interface SeedingEditorPlayer {
  id: string;
  name: string;
  startingRank: number;
  ratingNational: number;
  ratingInternational: number;
}

interface SeedingEditorProps {
  tournamentId: string;
  initialPlayers: SeedingEditorPlayer[];
  /** Display rule for the active rating shown next to each row. */
  ratingPreference?: "FIDE" | "DWZ";
  /**
   * Foreign ARBITER viewing someone else's tournament: keep the seed list and
   * bracket preview visible but hide reordering and save controls. Defaults
   * to false so any caller that omits it keeps full controls.
   */
  readOnly?: boolean;
  /** Double elimination with a split start: the brackets' own list below shows round 1. */
  splitStart?: boolean;
}

function sortBySeed(players: SeedingEditorPlayer[]): SeedingEditorPlayer[] {
  return [...players].sort((a, b) => a.startingRank - b.startingRank);
}

export function SeedingEditor({
  tournamentId,
  initialPlayers,
  ratingPreference = "FIDE",
  readOnly = false,
  splitStart = false,
}: SeedingEditorProps) {
  const t = useTranslations("knockout.seeding");
  const tc = useTranslations("common");
  const router = useRouter();
  const [players, setPlayers] = useState<SeedingEditorPlayer[]>(() =>
    sortBySeed(initialPlayers),
  );
  const [saving, setSaving] = useState(false);

  // Re-sync the locally reordered list when the server props change after
  // router.refresh(). Adjusting state during render is React's documented
  // replacement for a prop-mirroring effect.
  const [prevInitialPlayers, setPrevInitialPlayers] = useState(initialPlayers);
  if (initialPlayers !== prevInitialPlayers) {
    setPrevInitialPlayers(initialPlayers);
    setPlayers(sortBySeed(initialPlayers));
  }

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const ratingFor = (p: SeedingEditorPlayer) =>
    ratingPreference === "DWZ" ? p.ratingNational : p.ratingInternational;

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setPlayers((prev) => {
      const oldIdx = prev.findIndex((p) => p.id === active.id);
      const newIdx = prev.findIndex((p) => p.id === over.id);
      if (oldIdx < 0 || newIdx < 0) return prev;
      return arrayMove(prev, oldIdx, newIdx);
    });
  };

  const applyByRating = () => {
    setPlayers((prev) =>
      [...prev].sort((a, b) => ratingFor(b) - ratingFor(a)),
    );
  };

  const randomize = () => {
    setPlayers((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
      }
      return next;
    });
  };

  const previewPairs = useMemo(() => {
    const pairs = standardBracketSeeding(players.length);
    return pairs.map(([a, b]) => ({
      top: players[a] ?? null,
      bottom: b !== null ? players[b] ?? null : null,
    }));
  }, [players]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await apiFetch(
        `/api/tournaments/${tournamentId}/players/seeding`,
        {
          method: "PATCH",
          body: { playerIds: players.map((p) => p.id) },
          parse: "none",
          errorBody: "lenient",
        },
      );
      if (!res.ok) {
        toast.error(res.error ?? tc("internalServerError"));
        return;
      }
      toast.success(t("savedToast"));
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-2">
        <CardTitle>{t("title")}</CardTitle>
        {!readOnly && (
        <div className="flex gap-2 flex-wrap">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={applyByRating}
          >
            <Star className="h-4 w-4 mr-2" />
            {t("applyByRating")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={randomize}
          >
            <Shuffle className="h-4 w-4 mr-2" />
            {t("randomize")}
          </Button>
          <Button type="button" onClick={save} disabled={saving} size="sm">
            {saving ? tc("saving") : t("saveSeeds")}
          </Button>
        </div>
        )}
      </CardHeader>
      <CardContent>
        <p className="text-xs text-muted-foreground mb-3">{t("description")}</p>
        <div className="grid gap-4 md:grid-cols-2">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={onDragEnd}
          >
            <SortableContext
              items={players.map((p) => p.id)}
              strategy={verticalListSortingStrategy}
            >
              <ol className="space-y-1">
                {players.map((p, i) => (
                  <SeedRow
                    key={p.id}
                    player={p}
                    seed={i + 1}
                    rating={ratingFor(p)}
                    readOnly={readOnly}
                  />
                ))}
              </ol>
            </SortableContext>
          </DndContext>

          {!splitStart && <div className="border rounded-md p-3 bg-muted/30">
            <h3 className="text-sm font-medium mb-2">{t("preview")}</h3>
            <ul className="space-y-2 text-sm">
              {previewPairs.map((pair, i) => (
                <li key={i} className="border rounded-sm p-2 bg-background">
                  <div className="truncate">
                    {pair.top ? `${i + 1}. ${pair.top.name}` : "—"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t("vs")}
                  </div>
                  <div className="truncate">
                    {pair.bottom
                      ? pair.bottom.name
                      : t("byeLabel")}
                  </div>
                </li>
              ))}
            </ul>
          </div>}
        </div>
      </CardContent>
    </Card>
  );
}

function SeedRow({
  player,
  seed,
  rating,
  readOnly = false,
}: {
  player: SeedingEditorPlayer;
  seed: number;
  rating: number;
  readOnly?: boolean;
}) {
  const t = useTranslations("knockout.seeding");
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: player.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <li ref={setNodeRef} style={style}>
      <div className="flex items-center gap-2 rounded-md border bg-background p-2">
        {!readOnly && (
          <button
            type="button"
            className="cursor-grab touch-none text-muted-foreground"
            aria-label={t("dragToReorder")}
            {...attributes}
            {...listeners}
          >
            <GripVertical className="h-4 w-4" />
          </button>
        )}
        <span className="font-mono text-xs w-6 text-right text-muted-foreground">
          {seed}
        </span>
        <span className="flex-1 truncate">{player.name}</span>
        <span className="font-mono text-xs text-muted-foreground">
          {rating > 0 ? rating : ""}
        </span>
      </div>
    </li>
  );
}
