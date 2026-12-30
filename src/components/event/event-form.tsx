"use client";

import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  eventFormSchema,
  type EventFormValues,
  eventDefaults,
} from "@/lib/validations/event";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";
import { keepStoredSlugError, saveFailureFeedback } from "./event-form-logic";

interface EventFormProps {
  initialData?: EventFormValues & { id?: string };
  mode: "create" | "edit";
  /** A league season linked by a rollover (a season before / after it): it stays a season. */
  seasonLinked?: boolean;
}

export function EventForm({ initialData, mode, seasonLinked = false }: EventFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const t = useTranslations("event");
  const tc = useTranslations("common");

  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors },
  } = useForm<EventFormValues>({
    resolver: (async (values: EventFormValues, context: unknown, options: never) => {
      const result = await (zodResolver(eventFormSchema) as never as (
        v: EventFormValues,
        c: unknown,
        o: never,
      ) => Promise<{ values: object; errors: Record<string, unknown> }>)(values, context, options);
      if (mode !== "edit" || Object.keys(result.errors).length === 0) return result;
      // The stored slug the arbiter left alone keeps saving (event-form-logic.ts).
      const errors = keepStoredSlugError(result.errors, values, initialData);
      return Object.keys(errors).length === 0 ? { values, errors: {} } : { values: {}, errors };
    }) as never,
    defaultValues: initialData ?? eventDefaults,
  });

  const kind = useWatch({ control, name: "kind" });

  async function onSubmit(data: EventFormValues) {
    setLoading(true);
    try {
      const url =
        mode === "create" ? "/api/events" : `/api/events/${initialData?.id}`;
      const method = mode === "create" ? "POST" : "PUT";

      const response = await apiFetch<{ id: string }>(url, {
        method,
        body: data,
        errorBody: "lenient",
      });

      if (!response.ok) {
        // A publicSlug another event holds (POST and PUT: 409 with
        // details.field "publicSlug"): the message goes to that field only.
        const feedback = saveFailureFeedback(response, t("saveFailed"));
        if ("field" in feedback) setError(feedback.field, { type: "server", message: feedback.message });
        else toast.error(feedback.toast);
        setLoading(false);
        return;
      }

      const result = response.data;
      toast.success(t("saved"));
      router.push(`/events/${result.id}/edit`);
      router.refresh();
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setLoading(false);
    }
  }

  async function onDelete() {
    if (!initialData?.id) return;
    if (!window.confirm(t("deleteConfirm"))) return;
    setLoading(true);
    try {
      const r = await apiFetch(`/api/events/${initialData.id}`, { method: "DELETE", parse: "none", errorBody: "skip" });
      if (!r.ok) {
        toast.error(t("saveFailed"));
        setLoading(false);
        return;
      }
      toast.success(t("deleted"));
      router.push("/events");
      router.refresh();
    } catch {
      toast.error(t("saveFailed"));
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <div className="bg-form-card">
        <h2>{t("title")}</h2>

        <div className="bg-field" style={{ marginBottom: 12 }}>
          <label htmlFor="name" className="bg-label">
            {t("fields.name")}
          </label>
          <input id="name" className="bg-input" {...register("name")} />
          {errors.name && (
            <small style={{ color: "var(--bg-err)" }}>
              {errors.name.message}
            </small>
          )}
        </div>

        <div className="bg-field" style={{ marginBottom: 12 }}>
          <label htmlFor="publicSlug" className="bg-label">
            {t("fields.publicSlug")}
          </label>
          <input
            id="publicSlug"
            className="bg-input"
            {...register("publicSlug")}
          />
          <small>{t("fields.publicSlugHint")}</small>
          {errors.publicSlug && (
            <small style={{ color: "var(--bg-err)" }}>
              {errors.publicSlug.message}
            </small>
          )}
        </div>

        {/* Team leagues: a league season's team tournaments are its divisions. */}
        <div className="bg-grid-2" style={{ marginBottom: 12 }}>
          <div className="bg-field">
            <label htmlFor="kind" className="bg-label">
              {t("fields.kind")}
            </label>
            <select id="kind" className="bg-input" {...register("kind")}>
              {/* A season linked to the season before / after it stays a season (the PUT refuses it too). */}
              <option value="STANDARD" disabled={seasonLinked}>
                {t("kinds.STANDARD")}
              </option>
              <option value="LEAGUE_SEASON">{t("kinds.LEAGUE_SEASON")}</option>
            </select>
            <small>{seasonLinked ? t("fields.kindLockedHint") : t("fields.kindHint")}</small>
          </div>
          {kind === "LEAGUE_SEASON" && (
            <div className="bg-field">
              <label htmlFor="seasonLabel" className="bg-label">
                {t("fields.seasonLabel")}
              </label>
              <input id="seasonLabel" className="bg-input" placeholder="2026/27" {...register("seasonLabel")} />
              <small>{t("fields.seasonLabelHint")}</small>
              {errors.seasonLabel && (
                <small style={{ color: "var(--bg-err)" }}>{errors.seasonLabel.message}</small>
              )}
            </div>
          )}
        </div>

        <div className="bg-field" style={{ marginBottom: 12 }}>
          <label htmlFor="description" className="bg-label">
            {t("fields.description")}
          </label>
          <textarea
            id="description"
            rows={4}
            className="bg-textarea"
            {...register("description")}
          />
        </div>

        <div className="bg-grid-2" style={{ marginTop: 12 }}>
          <div className="bg-field">
            <label htmlFor="dateFrom" className="bg-label">
              {t("fields.dateFrom")}
            </label>
            <input
              id="dateFrom"
              type="date"
              className="bg-input"
              {...register("dateFrom")}
            />
          </div>
          <div className="bg-field">
            <label htmlFor="dateTo" className="bg-label">
              {t("fields.dateTo")}
            </label>
            <input
              id="dateTo"
              type="date"
              className="bg-input"
              {...register("dateTo")}
            />
            {errors.dateTo && (
              <small style={{ color: "var(--bg-err)" }}>
                {errors.dateTo.message}
              </small>
            )}
          </div>
        </div>

        <div className="bg-grid-3" style={{ marginTop: 12 }}>
          <div className="bg-field">
            <label htmlFor="location" className="bg-label">
              {t("fields.location")}
            </label>
            <input
              id="location"
              className="bg-input"
              {...register("location")}
            />
          </div>
          <div className="bg-field">
            <label htmlFor="latitude" className="bg-label">
              {t("fields.latitude")}
            </label>
            <input
              id="latitude"
              type="number"
              step="any"
              className="bg-input"
              {...register("latitude", { valueAsNumber: true })}
            />
          </div>
          <div className="bg-field">
            <label htmlFor="longitude" className="bg-label">
              {t("fields.longitude")}
            </label>
            <input
              id="longitude"
              type="number"
              step="any"
              className="bg-input"
              {...register("longitude", { valueAsNumber: true })}
            />
          </div>
        </div>

        <div className="bg-grid-3" style={{ marginTop: 12 }}>
          <div className="bg-field">
            <label htmlFor="organizer" className="bg-label">
              {t("fields.organizer")}
            </label>
            <input
              id="organizer"
              className="bg-input"
              {...register("organizer")}
            />
          </div>
          <div className="bg-field">
            <label htmlFor="website" className="bg-label">
              {t("fields.website")}
            </label>
            <input
              id="website"
              className="bg-input"
              {...register("website")}
            />
          </div>
          <div className="bg-field">
            <label htmlFor="email" className="bg-label">
              {t("fields.email")}
            </label>
            <input
              id="email"
              type="email"
              className="bg-input"
              {...register("email")}
            />
            {errors.email && (
              <small style={{ color: "var(--bg-err)" }}>
                {errors.email.message}
              </small>
            )}
          </div>
        </div>

        <div className="bg-field" style={{ marginTop: 12 }}>
          <label htmlFor="heroImageUrl" className="bg-label">
            {t("fields.heroImageUrl")}
          </label>
          <input
            id="heroImageUrl"
            type="url"
            className="bg-input"
            {...register("heroImageUrl")}
          />
          {errors.heroImageUrl && (
            <small style={{ color: "var(--bg-err)" }}>
              {errors.heroImageUrl.message}
            </small>
          )}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          gap: 10,
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        {mode === "edit" ? (
          <button
            type="button"
            className="bg-btn danger"
            disabled={loading}
            onClick={onDelete}
          >
            {t("delete")}
          </button>
        ) : (
          <span />
        )}
        <button type="submit" className="bg-btn acc" disabled={loading}>
          {loading ? tc("saving") : tc("save")}
        </button>
      </div>
    </form>
  );
}
