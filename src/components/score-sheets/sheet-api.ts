/** The requests of the score sheet page. */
import { apiFetch } from "@/lib/client/api-fetch";
import type { Letters, ResultTag, SheetEntry } from "@/lib/score-sheets/notation";
import type { OwnSheet, SheetInput } from "@/lib/score-sheets/store";

const base = (slug: string) => `/api/public/tournaments/${slug}/score-sheets`;
type Key = { playerId: string; gameNo: number };

export const photoUrl = (slug: string, id: string) => `${base(slug)}/photos/${id}`;
export const saveSheet = (slug: string, gameId: string, body: SheetInput) => apiFetch<OwnSheet>(`${base(slug)}/${gameId}`, { method: "PUT", body, keepalive: true });
export const removePhoto = (slug: string, id: string) => apiFetch(photoUrl(slug, id), { method: "DELETE" });
export const readPhotos = (slug: string, gameId: string, key: Key) => apiFetch<{ letters: Letters; entries: SheetEntry[]; result: ResultTag | null }>(`${base(slug)}/${gameId}/read`, { method: "POST", body: key });

const EDGE = 2048;
/** A phone's photo is larger than the upload allows: brought to the size it is kept in. What cannot be drawn is sent as it is. */
async function shrink(file: File): Promise<Blob> {
  try {
    const image = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, EDGE / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    return (await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.9))) ?? file;
  } catch {
    return file;
  }
}

export async function sendPhoto(slug: string, gameId: string, key: Key, file: File) {
  const form = new FormData();
  form.set("file", await shrink(file), "page.jpg");
  form.set("playerId", key.playerId);
  form.set("gameNo", String(key.gameNo));
  return apiFetch<OwnSheet>(`${base(slug)}/${gameId}/photos`, { method: "POST", rawBody: form });
}
