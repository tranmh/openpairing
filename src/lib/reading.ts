/**
 * Large text and high contrast (docs/plans/score-sheets-dwz-surveys-readability.md):
 * two attributes on `<html>`, each kept in its own cookie, so the server
 * writes them into the page. Until a visitor decides, the system's wish for
 * more contrast counts; the browser's own text size always does (all sizes
 * are relative to it).
 */
export const READING = { text: { cookie: "op-text", on: "large" }, contrast: { cookie: "op-contrast", on: "high" } } as const;
export type ReadingKey = keyof typeof READING;
export const READING_KEYS = Object.keys(READING) as ReadingKey[];

const OFF = "normal";

/** The attributes of `<html>` from the cookies; undefined where the visitor has not decided. */
export function readingAttributes(cookie: (name: string) => string | undefined): { "data-text"?: string; "data-contrast"?: string } {
  const value = (key: ReadingKey) => {
    const v = cookie(READING[key].cookie);
    return v === READING[key].on || v === OFF ? v : undefined;
  };
  return { "data-text": value("text"), "data-contrast": value("contrast") };
}

/** Runs before the first paint of a visitor who has not decided. */
export const SYSTEM_CONTRAST_SCRIPT = `(function(d){if(!d.dataset.contrast&&matchMedia("(prefers-contrast: more)").matches)d.dataset.contrast="high"})(document.documentElement)`;

export const isOn = (key: ReadingKey): boolean => document.documentElement.dataset[key] === READING[key].on;

const CHANGED = "op-reading";
export function setReading(key: ReadingKey, on: boolean): void {
  const value = on ? READING[key].on : OFF;
  document.documentElement.dataset[key] = value;
  document.cookie = `${READING[key].cookie}=${value};path=/;max-age=31536000;samesite=lax`;
  window.dispatchEvent(new Event(CHANGED));
}
export function onReadingChange(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}
