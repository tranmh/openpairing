import { NextResponse } from "next/server";
import { loadLandingHighlights } from "@/lib/landing/loaders";
import { route } from "@/lib/api/route";

export const GET = route(
  "GET /api/public/highlights",
  { ns: "common" },
  async () => {
    return NextResponse.json(await loadLandingHighlights(), {
      headers: { "Cache-Control": "no-store" },
    });
  },
);
