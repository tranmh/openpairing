/**
 * The context every action of PUT /api/tournaments/[id] receives from the
 * route (`../route.ts`): the guard result, the body and the translators the
 * route read before dispatching on `body.action`. The `_actions` folder is a
 * Next.js private folder (not routable); these modules are route-level code
 * (docs/plans/entropy-refactoring-round-2.md, Issue 3).
 */
import type { getTranslations } from "next-intl/server";
import type { requireTournamentAccess } from "@/lib/auth-helpers";

export type Translator = Awaited<ReturnType<typeof getTranslations>>;

/** `authed(await requireTournamentAccess(id))`. */
export type TournamentAccess = Exclude<Awaited<ReturnType<typeof requireTournamentAccess>>, { error: Response }>;

export interface PutActionContext {
  id: string;
  request: Request;
  /** The parsed JSON body (`{}` for a missing or malformed body). */
  body: Record<string, unknown>;
  authResult: TournamentAccess;
  /** `getTranslations("common")`. */
  tc: Translator;
  /** `getTranslations("apiError")`. */
  tE: Translator;
  /** `getTranslations("tournamentApi")`. */
  tApi: Translator;
}
