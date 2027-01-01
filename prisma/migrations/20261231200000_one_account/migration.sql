-- One account for everything (docs/plans/one-account.md): every ordinary
-- account takes part in tournaments and runs its own; PLAYER and VIEWER become
-- ARBITER, the stored value of an ordinary account. ADMIN and SUPER_ADMIN stay.
-- The enum keeps its values. Row locks on the changed "User" rows only.

-- A collaborator row of an account below the arbiter role had no effect (left
-- from before a demotion). It must not become a right on someone else's
-- tournament now. Rows of arbiters and admins are untouched.
DELETE FROM "TournamentCollaborator" c
USING "User" u
WHERE u."id" = c."userId" AND u."role" IN ('PLAYER', 'VIEWER');

UPDATE "User" SET "role" = 'ARBITER' WHERE "role" IN ('PLAYER', 'VIEWER');
