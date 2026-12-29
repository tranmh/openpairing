"use client";

import { useMemo, useRef, useState } from "react";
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
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Trash2, Check, X, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SectionHelp } from "@/components/ui/section-help";
import { HelpHint } from "@/components/ui/help-hint";
import {
  MAX_GALLERY_IMAGES,
  type ImageKindValue,
  type ImageStatusValue,
} from "@/lib/validations/tournament-image";
import { apiFetch } from "@/lib/client/api-fetch";

interface ManagerImage {
  id: string;
  kind: ImageKindValue;
  status: ImageStatusValue;
  caption: string | null;
  sortOrder: number;
  thumbUrl: string;
  fullUrl: string;
  uploadedByEmail: string | null;
}

export function TournamentMediaManager({
  tournamentId,
  initialImages,
}: {
  tournamentId: string;
  initialImages: ManagerImage[];
}) {
  const t = useTranslations("tournamentImages");
  const th = useTranslations("arbiterHelp");
  const [images, setImages] = useState<ManagerImage[]>(initialImages);
  const [busy, setBusy] = useState(false);

  const banner = images.find((i) => i.kind === "BANNER" && i.status === "APPROVED") ?? null;
  const pending = images.filter((i) => i.kind === "GALLERY" && i.status === "PENDING");
  const approved = useMemo(
    () =>
      images
        .filter((i) => i.kind === "GALLERY" && i.status === "APPROVED")
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [images],
  );

  async function refresh() {
    const res = await apiFetch<{ images: ManagerImage[] }>(`/api/tournaments/${tournamentId}/images`, {
      errorBody: "skip",
    });
    if (res.ok) setImages(res.data.images);
  }

  async function upload(file: File, kind: ImageKindValue) {
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("kind", kind);
      const res = await apiFetch(`/api/tournaments/${tournamentId}/images`, {
        method: "POST",
        rawBody: form,
        parse: "none",
        errorBody: "lenient",
      });
      if (!res.ok) {
        toast.error(res.error ?? t("uploadFailed"));
        return;
      }
      toast.success(t("uploaded"));
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function patch(id: string, body: Record<string, unknown>) {
    // Hand-built lowercase header kept verbatim, hence rawBody.
    const res = await apiFetch(`/api/tournaments/${tournamentId}/images/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      rawBody: JSON.stringify(body),
      parse: "none",
      errorBody: "lenient",
    });
    if (!res.ok) {
      toast.error(res.error ?? t("updateFailed"));
      return false;
    }
    return true;
  }

  async function remove(id: string) {
    const res = await apiFetch(`/api/tournaments/${tournamentId}/images/${id}`, {
      method: "DELETE",
      parse: "none",
      errorBody: "skip",
    });
    if (!res.ok) {
      toast.error(t("deleteFailed"));
      return;
    }
    setImages((prev) => prev.filter((i) => i.id !== id));
  }

  async function moderate(id: string, status: ImageStatusValue) {
    if (await patch(id, { status })) {
      if (status === "REJECTED") setImages((prev) => prev.filter((i) => i.id !== id));
      else await refresh();
    }
  }

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = approved.findIndex((i) => i.id === active.id);
    const newIndex = approved.findIndex((i) => i.id === over.id);
    const reordered = arrayMove(approved, oldIndex, newIndex);
    // Optimistic: stamp new sortOrder locally, persist each changed row.
    setImages((prev) =>
      prev.map((img) => {
        const pos = reordered.findIndex((r) => r.id === img.id);
        return pos === -1 ? img : { ...img, sortOrder: pos };
      }),
    );
    await Promise.all(reordered.map((img, pos) => patch(img.id, { sortOrder: pos })));
  }

  return (
    <div className="space-y-6">
      <SectionHelp text={th("media.section")} />
      {/* Banner */}
      <Card>
        <CardHeader>
          <CardTitle>{t("banner")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("bannerHelp")}</p>
          {banner ? (
            <div className="flex items-start gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={banner.thumbUrl}
                alt=""
                className="h-24 w-40 rounded object-cover"
              />
              <Button variant="destructive" size="sm" onClick={() => remove(banner.id)}>
                <Trash2 className="mr-1 h-4 w-4" />
                {t("removeBanner")}
              </Button>
            </div>
          ) : null}
          <UploadButton
            label={banner ? t("replaceBanner") : t("uploadBanner")}
            disabled={busy}
            onFile={(f) => upload(f, "BANNER")}
          />
        </CardContent>
      </Card>

      {/* Moderation queue */}
      {pending.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="inline-flex items-center gap-1.5">
              {t("moderationQueue")} ({pending.length})
              <HelpHint text={th("media.moderation")} />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {pending.map((img) => (
                <div key={img.id} className="space-y-2 rounded border p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.thumbUrl} alt="" className="aspect-[4/3] w-full rounded object-cover" />
                  {img.uploadedByEmail && (
                    <p className="truncate text-xs text-muted-foreground">{img.uploadedByEmail}</p>
                  )}
                  <div className="flex gap-1">
                    <Button size="sm" className="flex-1" onClick={() => moderate(img.id, "APPROVED")}>
                      <Check className="h-4 w-4" />
                    </Button>
                    <Button size="sm" variant="destructive" className="flex-1" onClick={() => moderate(img.id, "REJECTED")}>
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Gallery */}
      <Card>
        <CardHeader>
          <CardTitle>
            {t("gallery")} ({approved.length}/{MAX_GALLERY_IMAGES})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("galleryHelp")}</p>
          <UploadButton
            label={t("addPhotos")}
            disabled={busy || approved.length >= MAX_GALLERY_IMAGES}
            onFile={(f) => upload(f, "GALLERY")}
          />
          {approved.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noImages")}</p>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={approved.map((i) => i.id)} strategy={rectSortingStrategy}>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                  {approved.map((img) => (
                    <SortableImage
                      key={img.id}
                      img={img}
                      captionPlaceholder={t("captionPlaceholder")}
                      onCaptionBlur={(caption) => patch(img.id, { caption })}
                      onDelete={() => remove(img.id)}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function UploadButton({
  label,
  disabled,
  onFile,
}: {
  label: string;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = "";
        }}
      />
      <Button type="button" variant="outline" disabled={disabled} onClick={() => inputRef.current?.click()}>
        <Upload className="mr-2 h-4 w-4" />
        {label}
      </Button>
    </>
  );
}

function SortableImage({
  img,
  captionPlaceholder,
  onCaptionBlur,
  onDelete,
}: {
  img: ManagerImage;
  captionPlaceholder: string;
  onCaptionBlur: (caption: string) => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: img.id,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  return (
    <div ref={setNodeRef} style={style} className="space-y-2 rounded border p-2">
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img.thumbUrl} alt={img.caption ?? ""} className="aspect-[4/3] w-full rounded object-cover" />
        <button
          type="button"
          className="absolute left-1 top-1 cursor-grab rounded bg-black/50 p-1 text-white"
          {...attributes}
          {...listeners}
          aria-label="reorder"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      </div>
      <Input
        defaultValue={img.caption ?? ""}
        placeholder={captionPlaceholder}
        onBlur={(e) => {
          if (e.target.value !== (img.caption ?? "")) onCaptionBlur(e.target.value);
        }}
      />
      <Button size="sm" variant="destructive" className="w-full" onClick={onDelete}>
        <Trash2 className="mr-1 h-4 w-4" />
      </Button>
    </div>
  );
}
