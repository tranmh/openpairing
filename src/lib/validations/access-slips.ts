import { z } from "zod";

/** POST /api/tournaments/[id]/walkin-slips (optional body): which players get a new slip. */
export const accessSlipIssueSchema = z
  .object({
    playerIds: z.array(z.string().min(1)).max(1000).optional(),
    only: z.enum(["all", "selected", "missing"]).optional(),
  })
  .strict();

/** DELETE /api/tournaments/[id]/walkin-slips: whose slips to revoke (absent: all). */
export const accessSlipRevokeSchema = z.object({ playerIds: z.array(z.string().min(1)).max(1000).optional() }).strict();

/** POST /api/public/tournaments/[slugOrId]/portal/slip: the typed or scanned code. */
export const accessSlipSignInSchema = z.object({ code: z.string().min(1).max(40) }).strict();
