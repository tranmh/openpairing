# QA checklist — player profile: tournament view as superset of rating-list view

Change under test:

- `/public/players/[slugOrId]` stats strip is now additive: rating tiles
  (DWZ with index / Elo / Rapid / Blitz) render for ANY profile kind with
  rating-list backing, activity tiles (Turniere / Partien / Siege / Siegquote)
  render for any profile with tournaments here — up to 8 tiles.
- Title tag + club now render for canonical/stub profiles too (previously
  rating-list-only).
- Rating-list-only profiles must render exactly as before.

Automated coverage: `src/lib/public/__tests__/profile-stats.test.ts` (tile
composition incl. rating-list parity guard), `resolve-player-profile.test.ts`
(entry attached to every kind, OPT_OUT short-circuit unchanged), and the
player-viral api spec ("a profile with tournament history also shows its
rating-list identity", seeded `fide-12345001`).

## Matrix (profile kind × viewport × locale)

### Canonical claimed profile with tournaments + rating-list backing (`/public/players/fide-12345001` after seed)

- [ ] 1280 DE: GM tag + "SK Berlin" before the Claimed tag; 8 tiles — DWZ shows
      "rating - index", Elo/Rapid/Blitz "—" (player only on the seeded DWZ
      list), then Turniere/Partien/Siege/Siegquote; bio, chips, share bar,
      tournament table intact
- [ ] 375 DE: 8 tiles wrap cleanly (grid `minmax(140px, 1fr)`); no horizontal
      page scroll
- [ ] 768 EN: labels "Rapid"/"Tournaments"/"Win rate" correct
- [ ] AR (RTL): tile strip mirrors without broken borders; tags row wraps
- [ ] Embed panel offers exactly the rating types the badge can render (DWZ
      only for the seeded player)

### Stub profile (tournaments, unclaimed, on a rating list)

- [ ] Unclaimed tag + claim banner still present; title/club + 8 tiles render

### Stub profile with NO rating-list backing (email-keyed linked player)

- [ ] Activity tiles only; no title/club tags; no embed panel; no crash

### Rating-list-only profile (any `/public/players` search hit without tournaments)

- [ ] Pixel-identical to master: 4 rating tiles, title, club, claim banner,
      rating-history charts; NO activity tiles
- [ ] OG image and badge.svg unchanged

### Cross-cutting

- [ ] axe: zero violations on the profile page (strip keeps
      `aria-label="player stats"`, gains no interactive elements)
- [ ] `/public/players/compare?a=fide-12345001&b=…` unchanged
- [ ] Screenshot-tour artifact `43-pub-player-profile` re-captured and eyeballed
      (the tour saves artifacts, no committed baseline)
