"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { clubVenueDefaults, clubVenueSchema, type ClubVenueValues } from "@/lib/validations/league";
import { addVenue, deleteVenue, updateVenue } from "./league-api";
import { ConfirmDialog } from "./confirm-dialog";

interface Venue extends ClubVenueValues {
  id: string;
  number: number;
}

/**
 * A club's venues ("Spiellokal 1, 2 …"; team leagues, Phase 2): listed by
 * number, added / edited in place, removed. Read-only for another
 * organizer's club.
 */
export function ClubVenues({ clubId, venues, canEdit }: { clubId: string; venues: Venue[]; canEdit: boolean }) {
  const t = useTranslations("league");
  const [editing, setEditing] = useState<string | "new" | null>(null);

  return (
    <section className="bg-form-card" aria-labelledby="club-venues" data-testid="club-venues">
      <h4 id="club-venues">{t("venues.title")}</h4>
      {venues.length === 0 && editing !== "new" && <p style={{ color: "var(--bg-muted)" }}>{t("venues.empty")}</p>}
      <ul className="space-y-2">
        {venues.map((v) =>
          editing === v.id ? (
            <VenueEditor key={v.id} clubId={clubId} venue={v} onDone={() => setEditing(null)} />
          ) : (
            <li key={v.id} className="flex flex-wrap items-start justify-between gap-2 text-sm">
              <div>
                <div className="font-medium">
                  {t("venues.numbered", { number: v.number })}: {v.name}
                </div>
                <div style={{ color: "var(--bg-muted)" }}>{[v.address, v.city].filter(Boolean).join(", ")}</div>
                {v.notes && <div style={{ color: "var(--bg-muted)" }}>{v.notes}</div>}
              </div>
              {canEdit && (
                <Button type="button" size="sm" variant="outline" onClick={() => setEditing(v.id)}>
                  {t("venues.edit")}
                </Button>
              )}
            </li>
          ),
        )}
        {editing === "new" && <VenueEditor clubId={clubId} onDone={() => setEditing(null)} />}
      </ul>
      {canEdit && editing === null && (
        <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => setEditing("new")} data-testid="venue-add">
          + {t("venues.add")}
        </Button>
      )}
    </section>
  );
}

function VenueEditor({ clubId, venue, onDone }: { clubId: string; venue?: Venue; onDone: () => void }) {
  const t = useTranslations("league");
  const tc = useTranslations("common");
  const router = useRouter();
  const ids = useId();
  const [deleting, setDeleting] = useState(false);
  // Deleting asks in a dialog, not window.confirm (review finding 15 of Phase 2b).
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ClubVenueValues>({
    resolver: zodResolver(clubVenueSchema),
    defaultValues: venue
      ? { name: venue.name, address: venue.address ?? "", city: venue.city ?? "", notes: venue.notes ?? "" }
      : clubVenueDefaults,
  });
  const busy = isSubmitting || deleting;

  async function onSubmit(values: ClubVenueValues) {
    const r = venue ? await updateVenue(clubId, venue.id, values) : await addVenue(clubId, values);
    if (!r.ok) {
      toast.error(r.error || t("venues.saveFailed"));
      return;
    }
    toast.success(t("venues.saved"));
    onDone();
    router.refresh();
  }

  async function remove() {
    if (!venue) return;
    setDeleting(true);
    try {
      const r = await deleteVenue(clubId, venue.id);
      if (!r.ok) {
        toast.error(r.error || t("venues.saveFailed"));
        return;
      }
      setConfirmingDelete(false);
      onDone();
      router.refresh();
    } finally {
      setDeleting(false);
    }
  }

  const error = (key: keyof ClubVenueValues) =>
    errors[key] ? (
      <small role="alert" style={{ color: "var(--bg-err)" }}>
        {errors[key]?.message}
      </small>
    ) : null;

  return (
    <li className="rounded-md border p-3" data-testid="venue-editor">
      <form className="space-y-2" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="bg-grid-3">
          <label className="bg-field" htmlFor={`${ids}-name`}>
            <span className="bg-label">{t("venues.fields.name")}</span>
            <input id={`${ids}-name`} className="bg-input" aria-invalid={errors.name ? true : undefined} {...register("name")} />
            {error("name")}
          </label>
          <label className="bg-field" htmlFor={`${ids}-address`}>
            <span className="bg-label">{t("venues.fields.address")}</span>
            <input id={`${ids}-address`} className="bg-input" {...register("address")} />
            {error("address")}
          </label>
          <label className="bg-field" htmlFor={`${ids}-city`}>
            <span className="bg-label">{t("venues.fields.city")}</span>
            <input id={`${ids}-city`} className="bg-input" {...register("city")} />
            {error("city")}
          </label>
        </div>
        <label className="bg-field" htmlFor={`${ids}-notes`}>
          <span className="bg-label">{t("venues.fields.notes")}</span>
          <textarea id={`${ids}-notes`} className="bg-input" rows={2} {...register("notes")} />
          {error("notes")}
        </label>
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={busy} data-testid="venue-save">
            {busy ? tc("saving") : tc("save")}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onDone}>
            {tc("cancel")}
          </Button>
          {venue && (
            <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => setConfirmingDelete(true)} data-testid="venue-delete">
              {t("venues.delete")}
            </Button>
          )}
        </div>
      </form>
      <ConfirmDialog
        open={confirmingDelete}
        title={t("venues.delete")}
        description={t("venues.deleteConfirm")}
        confirmLabel={t("venues.delete")}
        busy={deleting}
        destructive
        onConfirm={() => void remove()}
        onCancel={() => setConfirmingDelete(false)}
        testId="venue-delete-confirm"
      />
    </li>
  );
}
