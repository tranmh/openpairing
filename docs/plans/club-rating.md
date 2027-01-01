# A club's own rating and games between members

A club (`LeagueClub`) keeps a rating of its own for its members. It counts the club's tournaments and the games members play outside tournaments. Whoever is a member of several clubs has a separate rating in each.

## Data (migration `20261230200000_club_rating`)

| Model | Holds |
|---|---|
| `ClubRatingSettings` | start value (1500), K (20), variant, a weight per mode, the confirmation rule; no row = the defaults |
| `ClubMember` | a member, with or without an account (`userId`), and the hash of an open invitation link |
| `ClubTournament` | a tournament of the club (at most one club per tournament), `countsForRating` |
| `ClubTournamentPlayer` | an admin's assignment of a tournament player to a member |
| `ClubGame` | a game outside tournaments with its state |

Migration impact: new empty tables only, no existing column changes, locks for milliseconds. Rollback and details are in the head of the migration. A tournament backup carries none of these rows; a restore of the same tournament keeps them (`BACKUP_MODELS`).

## Rating

- No rating is stored. Every read computes it from all counting games in the order they were played (`src/lib/club-rating/elo.ts`), so a corrected result or a changed setting needs no recalculation job.
- `PER_MODE`: one rating per mode (standard, rapid, blitz). `COMBINED`: one rating, K times the weight of the game's mode.
- A game counts when both players are members. Not counted: byes, forfeits, unfinished rounds, knockout tiebreak rounds, test copies, tournaments switched off.
- Each game of an encounter or a knockout match counts once with the result played; match weights of the tournament do not matter.
- Players are matched to members by account, FIDE id, national id, then name. An ambiguous match is left open. An admin can assign by hand.
- All seven tournament types feed the rating: individual types through their pairings, team types through their boards.

## Games outside tournaments

The rule in force when the game is entered is stored with it (`ClubGame.confirmation`).

| Rule | Counts | Opponent without an account |
|---|---|---|
| `OPPONENT` | after the opponent confirms | an admin confirms |
| `IMMEDIATE` | at once, the opponent can object | cannot object |
| `ADMIN` | after an admin confirms | the same |

An objection takes the game out until an admin confirms, corrects or rejects it. After the admin's decision there is no further objection. Every change raises `revision`; a decision names the revision it saw and gets 409 when the game changed meanwhile.

## Access

- Club admin: a `ClubOfficial` with `CLUB_ADMIN`, the club's creator, or the admin tier. Ranking and history: members and club admins only.
- An account joins through a single-use link, valid for 14 days (`/league/join/[token]`).
- Adding a tournament needs club admin rights and access to the tournament.
- A removed member leaves the ranking and loses the account link. Their games stay, so the others' ratings do not change.
- Hosted profile only, like all club pages.

## Club area

- Creating a club (`POST /api/league/clubs`) is open to every account, one club per month (admins: no limit; `src/lib/league/club-create.ts`), and makes the creator a member (linked account) and a `CLUB_ADMIN` in the same write. This replaces the first half of final review B3 (team-leagues.md, "creating a club appoints nobody") for clubs created from now on; the second half stays: a club admin reaches a team only where its director delegated it. Clubs that exist already are not changed.
- `/league/my/clubs/[clubId]/…`: tournaments, club rating, members and settings (club admins), the club's data (club admins). `ClubHeader` holds the tabs, `clubPageAccess` the guard: members and club admins, everyone else 404.
- `POST /api/league/clubs/[id]/tournaments` (a club admin whose account may run tournaments) creates the tournament, its players from the chosen members and the `ClubTournament` row in one transaction. "Members only" = visibility `DRAFT`: on no public page, but shown to the club's members in the club area. Pairings, table and participants are shown there for every tournament of the club, except league divisions, whose lineups and results may be held back (members get the public page only).
- The field is seeded by the club rating through `startingRank`. The club rating is never written as a national or FIDE rating (those columns feed the DWZ and FIDE reports); `unratedHandling: SORT_TO_END` lets players without a rating be paired, and the pre-round-1 order check does not ask for a sorted list while nobody has a national or FIDE rating (`isSeededByClubRating`).
- Drafts stay off every public page. The home page hero, the archive, the arbiter page and the public player profile read unpublished tournaments too; they filter with `PUBLISHED_TOURNAMENT_WHERE` (profile: `findPlayersForProfileKey({ publicView })`) now. A person's own export still lists them.
- Types: `SWISS`, `ROUND_ROBIN`, `KNOCKOUT`. The team types and `WAM` need teams or groups before round 1, which a list of members does not give: they are created as usual and added to the club in its settings.

## Tests

`src/lib/club-rating/__tests__/` (both variants, order and recalculation, matching, the state rules, and the routes on PGlite with all three confirmation rules) and `src/components/league/rating/__tests__/`.
