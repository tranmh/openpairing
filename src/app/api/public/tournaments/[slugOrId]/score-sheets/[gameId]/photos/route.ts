import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { readForm, route, validate } from "@/lib/api/route";
import { clientIp } from "@/lib/legacy-archive/rate-limit";
import { consumeRateLimit } from "@/lib/rate-limit";
import { addPhoto } from "@/lib/score-sheets/store";
import { ImageProcessingError } from "@/lib/storage/image";
import { MAX_IMAGE_BYTES } from "@/lib/validations/tournament-image";
import { sheetVisitor } from "../../_actions/shared";

const fieldsSchema = z.object({ playerId: z.string().min(1), gameNo: z.coerce.number().int().min(1).max(20) });

/** One page of the visitor's own score sheet (form: file, playerId, gameNo). */
export const POST = route<{ slugOrId: string; gameId: string }>(
  "POST /api/public/tournaments/[slugOrId]/score-sheets/[gameId]/photos",
  {
    ns: "apiError",
    onError: async (err) => {
      if (!(err instanceof ImageProcessingError)) return undefined;
      const t = await getTranslations("apiError");
      return err.code === "TOO_LARGE" ? NextResponse.json({ error: t("imageTooLarge") }, { status: 413 }) : NextResponse.json({ error: t("imageUnsupported") }, { status: 415 });
    },
  },
  async (request, { slugOrId, gameId }) => {
    const t = await getTranslations("apiError");
    const { tournament, players } = await sheetVisitor(slugOrId);
    if (players.size === 0) return NextResponse.json({ error: t("sheetNotYours") }, { status: 403 });
    if (!(await consumeRateLimit(`score-sheet:${clientIp(request)}`, 60, 60_000)).allowed) return NextResponse.json({ error: t("tooManyRequests") }, { status: 429 });
    if (Number(request.headers.get("content-length")) > MAX_IMAGE_BYTES * 1.5) return NextResponse.json({ error: t("imageTooLarge") }, { status: 413 });
    const form = await readForm(request);
    const { playerId, gameNo } = validate(fieldsSchema, { playerId: form.get("playerId"), gameNo: form.get("gameNo") }, { ns: "apiError", key: "invalidData" });
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: t("imageUploadEmpty") }, { status: 400 });
    if (file.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: t("imageTooLarge") }, { status: 413 });
    const outcome = await addPhoto(tournament.id, players, { gameId, gameNo, playerId }, Buffer.from(await file.arrayBuffer()));
    if (!outcome.ok) return outcome.reason === "full" ? NextResponse.json({ error: t("sheetPhotosFull") }, { status: 409 }) : NextResponse.json({ error: t("sheetNotYours") }, { status: 403 });
    return NextResponse.json(outcome.sheet, { status: 201 });
  },
);
