"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { leagueClubDefaults, leagueClubSchema, type LeagueClubValues } from "@/lib/validations/league";
import { createClub, deleteClub, updateClub } from "./league-api";
import { ConfirmDialog } from "./confirm-dialog";

interface Props {
  mode: "create" | "edit";
  initialData?: LeagueClubValues & { id: string };
  /** Another organizer's club: shown, not editable. */
  readOnly?: boolean;
  /** Its contact data is not shown to this viewer (club-store.ts): the contact fields are left out. */
  contactsHidden?: boolean;
  /** Phase 5: a club admin edits the club's data but does not delete the club. */
  canDelete?: boolean;
}

const CONTACT_FIELDS: ReadonlySet<string> = new Set(["contactName", "contactEmail", "contactPhone"]);

const TEXT_FIELDS = ["shortName", "zps", "contactName", "contactEmail", "contactPhone", "website"] as const;

/** A league club's details (team leagues, Phase 2). */
export function ClubForm({ mode, initialData, readOnly = false, contactsHidden = false, canDelete = true }: Props) {
  const t = useTranslations("league");
  const tc = useTranslations("common");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  // Deleting asks in a dialog, not window.confirm (review finding 15 of Phase 2b).
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LeagueClubValues>({
    resolver: zodResolver(leagueClubSchema),
    defaultValues: initialData ?? leagueClubDefaults,
  });

  async function onSubmit(values: LeagueClubValues) {
    setBusy(true);
    try {
      if (mode === "create") {
        const r = await createClub(values);
        if (!r.ok) {
          toast.error(r.error || t("clubs.saveFailed"));
          return;
        }
        toast.success(t("clubs.saved"));
        router.push(`/league/my/clubs/${r.data.id}/tournaments`);
      } else if (initialData) {
        const r = await updateClub(initialData.id, values);
        if (!r.ok) {
          toast.error(r.error || t("clubs.saveFailed"));
          return;
        }
        toast.success(t("clubs.saved"));
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!initialData) return;
    setBusy(true);
    try {
      const r = await deleteClub(initialData.id);
      if (!r.ok) {
        toast.error(r.error || t("clubs.saveFailed"));
        return;
      }
      setConfirmingDelete(false);
      toast.success(t("clubs.deleted"));
      router.push("/league/clubs");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} data-testid="club-form">
      <fieldset disabled={readOnly || busy} className="bg-form-card" style={{ border: 0 }}>
        <h2>{t("clubs.details")}</h2>
        {readOnly && <p style={{ color: "var(--bg-muted)" }}>{t("clubs.readOnly")}</p>}
        {contactsHidden && (
          <p style={{ color: "var(--bg-muted)" }} data-testid="club-contacts-hidden">
            {t("clubs.contactsHidden")}
          </p>
        )}
        <div className="bg-field" style={{ marginBottom: 12 }}>
          <label htmlFor="club-name" className="bg-label">
            {t("clubs.fields.name")}
          </label>
          <input id="club-name" className="bg-input" {...register("name")} />
          {errors.name && <small style={{ color: "var(--bg-err)" }}>{errors.name.message}</small>}
        </div>
        <div className="bg-grid-3">
          {TEXT_FIELDS.filter((field) => !(contactsHidden && CONTACT_FIELDS.has(field))).map((field) => (
            <div key={field} className="bg-field">
              <label htmlFor={`club-${field}`} className="bg-label">
                {t(`clubs.fields.${field}`)}
              </label>
              <input
                id={`club-${field}`}
                className="bg-input"
                type={field === "contactEmail" ? "email" : field === "website" ? "url" : "text"}
                {...register(field)}
              />
              {field === "zps" && <small>{t("clubs.fields.zpsHint")}</small>}
              {errors[field] && <small style={{ color: "var(--bg-err)" }}>{errors[field]?.message}</small>}
            </div>
          ))}
        </div>
      </fieldset>
      {!readOnly && (
        <div style={{ display: "flex", gap: 10, justifyContent: "space-between", alignItems: "center" }}>
          {mode === "edit" && canDelete ? (
            <button type="button" className="bg-btn danger" disabled={busy} onClick={() => setConfirmingDelete(true)} data-testid="club-delete">
              {t("clubs.delete")}
            </button>
          ) : (
            <span />
          )}
          <button type="submit" className="bg-btn acc" disabled={busy} data-testid="club-save">
            {busy ? tc("saving") : tc("save")}
          </button>
        </div>
      )}
      <ConfirmDialog
        open={confirmingDelete}
        title={t("clubs.delete")}
        description={t("clubs.deleteConfirm")}
        confirmLabel={t("clubs.delete")}
        busy={busy}
        destructive
        onConfirm={() => void onDelete()}
        onCancel={() => setConfirmingDelete(false)}
        testId="club-delete-confirm"
      />
    </form>
  );
}
