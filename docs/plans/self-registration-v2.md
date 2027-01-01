# Self-registration without the detour

- New tournaments are created with `registrationOpen` = true (form default and create POST; not: league divisions, follow-up finals, test copies, imports). Existing rows keep theirs.
- The form stands on the tournament page itself; closed / full / started / finished / past the deadline: one line instead (`lib/registration/state.ts`, the one rule for page and route).
- Who registers: the signed-in account (its address, shown, never asked), else the portal cookie's address, else an address typed in (required). A typed address is unproven: it never links the player to an account and claims no profile.
- `Registration.registeredByUserId` = the account; it may change or withdraw until the deadline / start. Without an account: the confirmation mail's personal link (`manageTokenHash`, SHA-256 only) does the same.
- `Tournament.registrationRequiredFields` (FIDE_ID, CLUB, BIRTH_YEAR, FEDERATION; default none), `registrationMaxPlayers` (null = no limit). Checked on the server. The arbiter's own entry is not affected.
- FIDE ID: looked up in the imported FIDE lists (then the DSB list, which carries FIDE IDs). Unknown → refused; other person → refused; small name differences → saved with a note (`Registration.fideCheck` = NAME_DIFFERS); no list / lookup failed → UNCHECKED. Notes go to the owner's mail and the registrations table.
- Abuse: attempts per address and per e-mail, a honeypot field, duplicate check inside the transaction (locked by tournament row), at most 20 open registrations per address.
- Registrations hold e-mail addresses: no public read returns one.
- The page stays cacheable: who is signed in, the prefilled fields and the own registrations are fetched by the browser (`GET /api/public/tournaments/[slugOrId]/registrations/mine`, no-store).

Migration: additive columns, one enum value (`WITHDRAWN`). Existing rows unchanged.
