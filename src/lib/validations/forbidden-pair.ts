import { z } from "zod";

export const forbiddenPairsPutSchema = z.object({
  pairs: z.array(
    z
      .object({
        player1Id: z.string().min(1),
        player2Id: z.string().min(1),
      })
      .refine((p) => p.player1Id !== p.player2Id, {
        message: "Players must be different",
      })
  ).refine(
    // ForbiddenPair is unique on (tournamentId, player1Id, player2Id): the same
    // pair twice made the replacing createMany fail (a 500). The reversed pair
    // forbids the same game, so it counts as the same pair.
    (pairs) =>
      new Set(pairs.map((p) => [p.player1Id, p.player2Id].sort().join("\u0000"))).size === pairs.length,
    { message: "Each pair of players may be listed only once" },
  ),
});

export type ForbiddenPairsPutBody = z.infer<typeof forbiddenPairsPutSchema>;
