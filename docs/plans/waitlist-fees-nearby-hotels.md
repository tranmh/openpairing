# Waiting list, entry fees and receipts, tournaments nearby, hotels

Brief of 2026-12-31, package 1 of 3. Existing tournaments and registrations stay as they are.

## Waiting list (`src/lib/registration/waitlist.ts`)
- `Registration.status = WAITLISTED`, ordered by `waitlistPosition`. A visitor joins only by saying so (`joinWaitlist`), so nobody ends up there unasked.
- **One writer**, `fillFreedPlaces`: under the Tournament row lock it counts the entrants, moves as many waiting entries to `PENDING` as places are free, and commits. It is idempotent, so every event that may free a place simply calls it. The mail goes out after the commit, by the call that did the move: one mail each.
- Automatic until the deadline or the start; afterwards the arbiter promotes by hand, never past the limit.
- `WaitlistEvent` is the history. `promotionMail` = PENDING / SENT / FAILED; a failed mail keeps the place, is shown to the arbiter and mailed to the owner.
- The mail's link carries a token of its own (`promotionTokenHash`), so the link of the first confirmation keeps working. A promoted entry may be withdrawn until the start.
- Team registrations have no waiting list (the brief speaks of players).

## Entry fees (`src/lib/fees/`)
- `Tournament.entryFeeAmount` = the normal price, `entryFeeTiers` = YOUTH (year of the tournament − year of birth ≤ limit), TITLE, EARLY_BIRD (until the end of the day in Europe/Berlin). The lowest price wins, nothing is added up.
- The price and its reason are written on the registration when it is made (`feeAmount`, `feeTier`) and copied to the player on approval. Later changes of the tiers do not touch them. The waiting list keeps the time of the first registration.
- `FeeStatus` gets `REFUNDED`. Payments: cash or transfer.
- `Receipt`: a row is a finished document (snapshot), numbered per organiser and year (`ReceiptCounter`, taken in the same transaction: no gaps). A database trigger refuses every UPDATE. A correction is a cancellation document plus a new receipt.
- PDF: `pdf-lib` (approved by the user) with an embedded Unicode font (Liberation Sans, OFL).

## Tournaments nearby (`src/lib/geo/`)
- German postal codes from GeoNames (CC BY 4.0, named on the page), shipped as a file; great-circle distance.
- The device position is asked for on click, sent once in a request body, answered with the nearest postal code, stored nowhere.
- A tournament's place: its coordinates, else `postalCode`, else a postal code in `location`.

## Hotels
- `Tournament.accommodations` (JSON, `src/lib/accommodation/schema.ts`), edited in the settings of a tournament of more than one day, shown on the public page. No booking in the app.

## Migration
`20270103120000_waitlist_fees_nearby_hotels`: additive (nullable columns, enum values, three new tables, one trigger). No row is rewritten.
