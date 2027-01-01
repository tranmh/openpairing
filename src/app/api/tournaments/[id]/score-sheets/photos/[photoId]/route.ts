import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, exit, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { deletePhoto, findPhoto } from "@/lib/score-sheets/store";
import { getStorage } from "@/lib/storage";
import { photoResponse } from "@/app/api/public/tournaments/[slugOrId]/score-sheets/_actions/shared";

type Params = { id: string; photoId: string };

async function photoFor({ id, photoId }: Params) {
  authed(await requireTournamentAccess(id));
  const photo = await findPhoto(id, photoId, null);
  if (!photo) exit(NextResponse.json({ error: (await getTranslations("common"))("notFound") }, { status: 404 }));
  return photo;
}

export const GET = route<Params>("GET /api/tournaments/[id]/score-sheets/photos/[photoId]", { ns: "common" }, async (_request, params) => {
  const file = await getStorage().get((await photoFor(params)).storageKey);
  return file ? photoResponse(file) : NextResponse.json({ error: (await getTranslations("common"))("notFound") }, { status: 404 });
});

export const DELETE = route<Params>("DELETE /api/tournaments/[id]/score-sheets/photos/[photoId]", { ns: "common" }, async (_request, params) => {
  await deletePhoto(await photoFor(params));
  return NextResponse.json({ success: true });
});
