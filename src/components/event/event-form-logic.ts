/**
 * Pure decisions of EventForm (event-form.tsx).
 */

import { isStoredSlugSentBack } from "@/lib/validations/slug";

/**
 * The errors of a submit without the slug field's when the arbiter left the
 * stored slug as it was: a slug stored before the slug rule existed keeps
 * saving (D5.5; the event PUT's `parseEventUpdate` does the same), so nobody
 * is forced to move a public URL. A changed slug meets the rule. `initial`
 * is the stored event (edit), none on create.
 */
export function keepStoredSlugError<E extends Partial<Record<string, unknown>>>(
  errors: E,
  values: { publicSlug?: string },
  initial: { publicSlug?: string } | undefined,
): E {
  if (!initial || errors.publicSlug === undefined) return errors;
  if (!isStoredSlugSentBack(values.publicSlug, initial.publicSlug)) return errors;
  const out = { ...errors };
  delete out.publicSlug;
  return out;
}

/**
 * The message the slug field shows after a refused save: the event POST and
 * PUT answer a publicSlug another event holds with 409 { error, details:
 * { field: "publicSlug" } } (decision 2026-12-13). `null` for any other
 * refusal (those stay a toast).
 */
export function slugTakenMessage(
  response: { status: number; error?: string; body?: unknown },
  fallback: string,
): string | null {
  const details = (response.body as { details?: unknown } | undefined)?.details;
  const field =
    details && typeof details === "object" && !Array.isArray(details)
      ? (details as { field?: unknown }).field
      : undefined;
  if (response.status !== 409 || field !== "publicSlug") return null;
  return response.error || fallback;
}

/**
 * What EventForm shows for a refused save: the slug field's error when the
 * server names that field (and no toast — the message would show twice),
 * otherwise a toast.
 */
export function saveFailureFeedback(
  response: { status: number; error?: string; body?: unknown },
  fallback: string,
): { field: "publicSlug"; message: string } | { toast: string } {
  const slugMessage = slugTakenMessage(response, fallback);
  if (slugMessage) return { field: "publicSlug", message: slugMessage };
  return { toast: response.error || fallback };
}
