import { NextResponse } from "next/server";
import path from "node:path";
import {
  requireTournamentAccess,
  requireConfigPermission,
} from "@/lib/auth-helpers";
import { convert, ConvertError, SUPPORTED_EXTENSIONS } from "@/lib/description/convert";
import { getTranslations } from "next-intl/server";
import { authed, pass, route } from "@/lib/api/route";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/description/upload",
  { ns: "common" },
  async (request, { id }) => {
    const tApi = await getTranslations("tournamentApi");

    const { permission } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: tApi("uploadInvalidFormData"), code: "BAD_REQUEST" },
        { status: 400 },
      );
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: tApi("uploadMissingFile"), code: "BAD_REQUEST" },
        { status: 400 },
      );
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: tApi("uploadFileTooLarge"), code: "FILE_TOO_LARGE" },
        { status: 413 },
      );
    }

    const ext = path.extname(file.name).toLowerCase();
    const supported = SUPPORTED_EXTENSIONS as readonly string[];
    if (ext === ".doc") {
      return NextResponse.json(
        {
          error: tApi("uploadLegacyDocUnsupported"),
          code: "UNSUPPORTED_FORMAT",
        },
        { status: 415 },
      );
    }
    if (!supported.includes(ext)) {
      return NextResponse.json(
        {
          error: tApi("uploadUnsupportedFileType", { allowed: supported.join(", ") }),
          code: "UNSUPPORTED_FORMAT",
        },
        { status: 415 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    try {
      const html = await convert(buffer, ext);
      return NextResponse.json({ html });
    } catch (err) {
      console.error(
        `[description-upload] tournament=${id} file=${file.name} ext=${ext} size=${file.size} failed:`,
        err,
      );
      if (err instanceof ConvertError) {
        const status =
          err.code === "UNSUPPORTED_FORMAT"
            ? 415
            : err.code === "OUTPUT_TOO_LARGE"
            ? 413
            : 422;
        return NextResponse.json(
          { error: err.message, code: err.code },
          { status },
        );
      }
      return NextResponse.json(
        { error: tApi("uploadConversionFailed"), code: "CONVERSION_FAILED" },
        { status: 422 },
      );
    }
  },
);
