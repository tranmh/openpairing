import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { exit, route } from "@/lib/api/route";
import { deletePhoto, findPhoto } from "@/lib/score-sheets/store";
import { getStorage } from "@/lib/storage";
import { photoResponse, sheetVisitor } from "../../_actions/shared";

type Params = { slugOrId: string; photoId: string };

async function ownPhoto({ slugOrId, photoId }: Params) {
  const { tournament, players } = await sheetVisitor(slugOrId);
  const photo = await findPhoto(tournament.id, photoId, players);
  if (!photo) exit(NextResponse.json({ error: (await getTranslations("apiError"))("notFound") }, { status: 404 }));
  return photo;
}

/** A photo, for the player whose sheet it is. */
export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/score-sheets/photos/[photoId]", { ns: "apiError" }, async (_request, params) => {
  const file = await getStorage().get((await ownPhoto(params)).storageKey);
  return file ? photoResponse(file) : NextResponse.json({ error: (await getTranslations("apiError"))("notFound") }, { status: 404 });
});

export const DELETE = route<Params>("DELETE /api/public/tournaments/[slugOrId]/score-sheets/photos/[photoId]", { ns: "apiError" }, async (_request, params) => {
  await deletePhoto(await ownPhoto(params));
  return NextResponse.json({ success: true });
});
