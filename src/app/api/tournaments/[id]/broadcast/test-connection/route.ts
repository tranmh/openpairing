import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { consumeRateLimit } from "@/lib/rate-limit";
import { broadcastTestConnectionSchema } from "@/lib/validations/broadcast";
import { testLiveChessConnection } from "@/lib/broadcast/livechess/supervisor";
import { authed, parseBody, route } from "@/lib/api/route";

const TEST_RATE_LIMIT_MAX = 20;
const TEST_RATE_LIMIT_WINDOW_MS = 60_000;

/**
 * One-shot LiveChess connection probe for the arbiter "test connection"
 * button. Opens a WebSocket to the venue address and reports reachability;
 * ingests nothing.
 */
type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/broadcast/test-connection",
  { ns: "apiError" },
  async (request, { id }) => {
    const tE = await getTranslations("apiError");
    authed(await requireTournamentAccess(id));

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rl = await consumeRateLimit(
      `broadcast-test:${ip}`,
      TEST_RATE_LIMIT_MAX,
      TEST_RATE_LIMIT_WINDOW_MS,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: tE("tooManyRequests") },
        { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
      );
    }

    const { url } = await parseBody(request, broadcastTestConnectionSchema, {
      ns: "apiError",
      key: "validationFailed",
    });

    const result = await testLiveChessConnection(url, { timeoutMs: 5_000 });
    return NextResponse.json(result);
  },
);
