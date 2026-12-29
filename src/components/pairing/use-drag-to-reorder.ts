"use client";

import {
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";

/**
 * Reorder a list by moving the item with `activeId` to the position of the
 * item with `overId`. Pure — extracted from pairings-view.tsx's
 * `handleDragEnd` body so the index math is directly unit-testable.
 */
export function reorderPairings<T extends { id: string }>(
  items: T[],
  activeId: string,
  overId: string
): T[] {
  const oldIndex = items.findIndex((p) => p.id === activeId);
  const newIndex = items.findIndex((p) => p.id === overId);
  return arrayMove(items, oldIndex, newIndex);
}

/**
 * Drag-to-reorder wiring for the manual pairing editor's board list.
 * Extracted from pairings-view.tsx unchanged: same dnd-kit sensors config
 * and the same drag-end handler (skip when dropped on itself or outside a
 * droppable), just relocated behind a hook.
 */
export function useDragToReorder<T extends { id: string }>(
  setItems: (updater: (prev: T[]) => T[]) => void
) {
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    setItems((prev) => reorderPairings(prev, active.id as string, over.id as string));
  }

  return { sensors, handleDragEnd };
}
