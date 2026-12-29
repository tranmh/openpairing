# QA — chess-results.com language set (31 locales)

Adds the chess-results.com language set so OpenPairing2 offers the same
languages a chess organiser already knows from chess-results.com.

## Locales

Source-authored: `de` (default), `en`.
Hand-translated: `fr`, `ro`.
Machine-translated (this change), 27 new:

`ar, hy, az, bs, bg, ca, zh, hr, cs, da, fi, el, id, it, ja, mk, lt, nl,
pl, pt, ru, sr, sk, sv, tr, uk, vi`

Translation backends: argostranslate (offline NMT) for the 22 with models;
the unofficial Google endpoint for the 5 without (`hy, bs, hr, mk, sr`).
Pipeline lives in `scripts/i18n/` and is re-runnable.

> Faroese (`fo`) is intentionally **excluded**: argos has no model and the
> Google endpoint was unreliable for it, so there is no dependable
> machine-translation source. It can be added later by extending the locale
> set and generating a bundle once a source is available.

## Automated gates (vitest)

- `src/i18n/__tests__/translations.test.ts` — key parity vs `en.json`, no empty
  values, placeholder parity, <25% identical-to-English, 31-locale list.
- `src/app/help/__tests__/content-parity.test.ts` — help content structure
  (counts/icons/ids/badges) parity + actually-translated for every locale.
- `src/lib/email/__tests__/locale.test.ts` — every locale normalizes to itself.
- `src/i18n/__tests__/proxy.test.ts` — routing honours all 31 locales.

## E2E (Playwright, api project)

- `e2e/tests/api/i18n-locales.spec.ts` — every locale cookie drives
  `<html lang>`, RTL locales (`ar`) get `dir="rtl"`, manifest advertises the
  locale, unsupported cookie falls back to `de`.

## UI/UX matrix

The language switcher changed from inline buttons to a compact `<select>`
(31 options is too many for the dark top bar). Verify:

- [ ] Switcher renders in `navbar` + `mobile-nav` at 375 / 768 / 1280 px.
- [ ] Selecting a language sets the `NEXT_LOCALE` cookie and refreshes.
- [ ] `de` / `en` / `fr` / `ro` unaffected (regression).
- [ ] Arabic (`ar`) renders right-to-left (`dir="rtl"` on `<html>`).
- [ ] CJK locales (`zh`, `ja`) render without font fallback boxes.
- [ ] Switcher is keyboard-operable; `focus-visible` outline present.
- [ ] axe: zero WCAG 2 A/AA violations on a page with the switcher.

## Known limitations

- Translations for the 27 new locales are machine-quality and not
  human-reviewed; `de`/`en` remain the source of truth, `fr`/`ro` stay
  hand-translated.
- Only `ar` is wired for RTL; deeper RTL layout polish (mirrored icons,
  logical-property sweeps) is out of scope for this change.
- Faroese (`fo`) is excluded — see note above.
