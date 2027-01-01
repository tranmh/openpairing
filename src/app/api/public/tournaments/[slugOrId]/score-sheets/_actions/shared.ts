/** What the player's score sheet routes share: the published tournament and the visitor's own players. */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { exit } from "@/lib/api/route";
import { playerIdsOfIdentity } from "@/lib/online/visitor";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { visitorIdentity } from "../../online/_actions/shared";

export async function sheetVisitor(slugOrId: string) {
  const tournament = await resolvePublicTournamentForApi(slugOrId);
  if (!tournament) exit(NextResponse.json({ error: (await getTranslations("apiError"))("tournamentNotFound") }, { status: 404 }));
  return { tournament, players: await playerIdsOfIdentity(tournament.id, await visitorIdentity(tournament.id)) };
}

/** The answer for a photo: never kept by a shared cache. */
export const photoResponse = (file: { body: Uint8Array; contentType: string }) =>
  new NextResponse(new Uint8Array(file.body), { headers: { "Content-Type": file.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
