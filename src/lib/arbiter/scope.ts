import { resolveArbiter, type ResolvedArbiter } from "@/lib/public/resolve-arbiter";
import type { ArbiterScope } from "@/lib/arbiter/aggregate";

/**
 * Convenience wrapper used by API routes: resolve a [slugOrId] string into the
 * tuple {resolved, scope}, or null when not found. Routes use this to short-
 * circuit with a 404 before doing any DB filtering.
 */
export async function resolveArbiterScope(slugOrId: string): Promise<{
  resolved: ResolvedArbiter;
  scope: ArbiterScope;
} | null> {
  const resolved = await resolveArbiter(slugOrId);
  if (!resolved) return null;
  const scope: ArbiterScope =
    resolved.kind === "canonical"
      ? { kind: "canonical", userId: resolved.user.id }
      : { kind: "stub", aliasId: resolved.alias.id };
  return { resolved, scope };
}
