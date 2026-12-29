import { NextResponse } from "next/server";
import { loadLiveStandings } from "@/lib/landing/loaders";
import { route } from "@/lib/api/route";

export const GET = route(
  "GET /api/public/live-standings",
  { ns: "common" },
  async () => {
    return NextResponse.json(await loadLiveStandings(), {
      headers: { "Cache-Control": "no-store" },
    });
  },
);
