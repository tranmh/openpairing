/**
 * The 409 explained-block answer of an offline refusal (finding 73): the
 * shared `blockBody` (`error`, `code` = the refusal's own code, `block`),
 * translated in the request's locale. A response builder of the offline
 * guards and local routes, like `checkoutGuardResponse` (finding 49 / 56 (1)).
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { BLOCK_STATUS, blockBody, type BlockInstance, type MessageParams } from "@/lib/blocks/response";

export async function syncBlockResponse(instance: BlockInstance, tournamentId: string): Promise<NextResponse> {
  const t = (await getTranslations("blocks")) as unknown as (key: string, params?: MessageParams) => string;
  const body = blockBody(instance, (_ns, key, params) => t(key, params), tournamentId);
  return NextResponse.json(body, { status: BLOCK_STATUS });
}
