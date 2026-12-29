# Plan — Fix dark-band button contrast bugs

## Context

After the "Board Grid" design overhaul (commit `6cd3408` — *feat(design): Board Grid redesign across the whole app*), two parallel styling systems coexist:

- **Board Grid** (`.bg-top`, `.bg-hero`, `.bg-kiosk-head`, `.bg-btn.*`) — dark bands use `var(--bg-dark)` = `#1c1c1a` with cream text `var(--bg-inv)` = `#eae6dd`.
- **shadcn / Tailwind tokens** (`bg-background`, `bg-muted`, `text-foreground`, `Button` variants) — these resolve to light-mode values (cream bg + ink text). There is no `dark:` override that activates inside Board Grid dark bands.

When System-B components were placed inside System-A dark containers, colors collided. A user reported two instances on `https://openpairing.org/public/tournaments/test-ssm-2026`:

1. **"Bearbeiten" pill — black-on-black.** `src/components/public/public-tournament-chrome.tsx:187` rendered `<Link className="bg-btn ghost sm">` inside `<div className="bg-hero">`. `.bg-btn.ghost` sets `color: var(--bg-ink)` (`#1c1c1a`) — identical to the hero background. The light border (`#bab2a0`) was the only thing that hinted there was a button there.
2. **"Verwalten" button — cream-on-cream.** `src/components/nav/mode-toggle.tsx:19` used the shadcn `outline` variant (`bg-background hover:bg-muted hover:text-foreground`). It rendered inside `<header className="bg-top">` (`src/components/nav/navbar.tsx:25`). At rest the button was `bg-background` cream with text that inherited `.bg-top`'s cream color → cream on cream. Text only became readable on hover.

Two further locations worked only because a developer patched the symptom inline — leaving the underlying CSS rule wrong:

- `src/components/landing/landing-hero.tsx:199` — `style={{ borderColor: "#4a4a44", color: "var(--bg-inv)" }}`.
- `src/components/tournament/tournament-hero.tsx:118` — `style={{ background: "transparent", borderColor: "rgba(255,255,255,0.25)", color: "var(--bg-inv)" }}`.

The root issue is that `.bg-btn.ghost` hard-codes a *light-context* color (`var(--bg-ink)`) with no opposite variant for dark-band placement, and the shadcn `Button outline` / `ghost` variants have no `[data-on-dark]` / `dark:` adaptation for our Board Grid dark bands.

## Approach

### 1. Introduce a dark-band ghost variant in `src/app/globals.css`

Add a `.bg-btn.ghost.on-dark` modifier directly after the existing `.bg-btn.ghost` rules:

```css
.bg-btn.ghost.on-dark { color: var(--bg-inv); border-color: rgba(255, 255, 255, 0.25); }
.bg-btn.ghost.on-dark:hover { background: rgba(255, 255, 255, 0.06); border-color: var(--bg-inv); }
```

Rationale: the existing `.bg-btn.ghost` rule is correct on light backgrounds (~70% of call sites), so we *add* a modifier rather than flipping the default. The class name `on-dark` makes intent explicit at the call site.

### 2. Apply `.on-dark` to dark-band ghost buttons

- `src/components/public/public-tournament-chrome.tsx:187` — add `.on-dark`. *Fixes the user-reported "Bearbeiten" bug.*
- `src/components/landing/landing-hero.tsx:199` — add `.on-dark`, drop inline `style`.
- `src/components/tournament/tournament-hero.tsx:118` — add `.on-dark`, drop inline `style`.

### 3. Fix the shadcn-on-dark navbar buttons

`src/components/nav/mode-toggle.tsx` — replace the shadcn `Button outline` variant with Board-Grid markup (`className="bg-btn ghost on-dark sm"`). One change covers both `variant="dashboard"` ("Public View") and `variant="public"` ("Verwalten"). *Fixes the user-reported "Verwalten" bug.*

`src/components/nav/user-menu.tsx` — the `<ChevronDown>` icon used `text-muted-foreground` which resolves to `#7a766c` on dark `.bg-top` (~1.5:1 contrast, WCAG fail). Swap to `opacity-70` so the icon tracks the inherited cream color.

The mobile-nav hamburger (`Button variant="ghost"`) inherits cream from `.bg-top` at rest (no `bg-*` class) and stays readable; no change needed.

### 4. Extra contrast sweep

Audited all `.bg-btn ghost` usages and shadcn `outline` / `ghost` Button variants. Confirmed:

- Only `mode-toggle.tsx` and `user-menu.tsx` chevron sit inside `.bg-top` (now fixed).
- Only `public-tournament-chrome.tsx`, `landing-hero.tsx`, and `tournament-hero.tsx` use `.bg-btn ghost` inside hero / dark bands (now fixed).
- Every other `.bg-btn.ghost` site renders on a light surface (`.bg`, `.bg-surface`, `.bg-panel`, body cream). No further fix needed.
- `language-switcher.tsx` was already overriding inline — left untouched.

### 5. Tests & QA coverage

- **Vitest** — `src/app/__tests__/globals-css.test.ts` asserts `.bg-btn.ghost.on-dark` exists in `globals.css` with the expected `color: var(--bg-inv)` and a `border-color`.
- **Playwright** — `e2e/tests/ui/dark-band-buttons.spec.ts` exercises 375 / 1280 viewports, owner-authenticated public-tournament page + landing. For each: computed-style assertion (color resolves to cream), axe-core zero serious/critical violations on the `.bg-hero` region, screenshot snapshot of the pill.
- **Manual QA matrix** — `docs/qa/dark-band-button-contrast.md` lists `(surface × role × viewport × locale)` cells for the surfaces automation can't reach (S3, S4, S6).

## Files modified

- `src/app/globals.css` — added `.bg-btn.ghost.on-dark` rules.
- `src/components/public/public-tournament-chrome.tsx` — added `.on-dark` to edit pill.
- `src/components/landing/landing-hero.tsx` — added `.on-dark`, dropped inline `style`.
- `src/components/tournament/tournament-hero.tsx` — added `.on-dark`, dropped inline `style`.
- `src/components/nav/mode-toggle.tsx` — replaced shadcn `outline` variant with `bg-btn ghost on-dark sm`; removed unused imports.
- `src/components/nav/user-menu.tsx` — chevron uses `opacity-70` instead of `text-muted-foreground`.
- `src/app/__tests__/globals-css.test.ts` — new regression test.
- `e2e/tests/ui/dark-band-buttons.spec.ts` — new Playwright spec.
- `docs/qa/dark-band-button-contrast.md` — new QA matrix.

## Verification

1. `npm run dev`, open `http://localhost:3000/public/tournaments/<seed-slug>` as ARBITER owner — "Bearbeiten" pill in the dark hero band reads in cream against the dark band.
2. Same page, top navbar — "Verwalten" / "Public View" toggle visible on `.bg-top`.
3. `/` landing page (with a live tournament) — "View Pairings" ghost CTA readable in hero band.
4. `npm run lint` — clean.
5. `npm test` — `globals-css` regression passes.
6. `npm run test:e2e:ui -- dark-band-buttons` — computed-style + axe pass, snapshots match.
