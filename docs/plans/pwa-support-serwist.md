# Plan: Add PWA Support

> **Note (2026-12-14):** this plan describes `@serwist/next`; the code uses `@serwist/turbopack` (worker `src/app/sw.ts` served by `src/app/serwist/[path]/route.ts` at `/serwist/sw.js`). The worker was not registered until the web push feature, which registers it on every page (`src/components/pwa/sw-register.tsx`) and narrows its caching (`src/lib/sw/`); see `docs/plans/web-push-notifications.md` §5.

## Context
Swiss Manager has no PWA infrastructure. Adding PWA support makes the app installable on mobile/desktop and provides basic offline capabilities (cached pages, offline fallback).

## Approach: Serwist
Use `@serwist/next` + `serwist` — the actively maintained successor to `next-pwa`, compatible with Next.js 16 and Turbopack.

## Changes

### 1. Install dependencies
```
npm install @serwist/next serwist
```

### 2. New files

| File | Purpose |
|------|---------|
| `src/app/sw.ts` | Service worker with precaching, runtime caching (`defaultCache`), offline fallback |
| `src/app/manifest.ts` | Web app manifest via Next.js metadata API (auto-served at `/manifest.webmanifest`) |
| `src/app/offline/page.tsx` | Offline fallback page shown when navigation fails without network |
| `public/icons/icon-192.png` | 192x192 app icon (generated from favicon.ico via sharp) |
| `public/icons/icon-512.png` | 512x512 app icon |
| `public/icons/icon-512-maskable.png` | 512x512 maskable icon (80% safe zone) |

### 3. Modified files

- **`next.config.ts`** — Wrap with `withSerwistInit({ swSrc, swDest, disable: dev })`
- **`src/app/layout.tsx`** — Add `appleWebApp`, `formatDetection` to metadata; export `viewport` with theme colors
- **`tsconfig.json`** — Add `"WebWorker"` to `lib`, add `@serwist/next/typings` to `types`
- **`.gitignore`** — Exclude generated `public/sw.js`, `public/sw.js.map`, `public/swe-worker-*.js`

### 4. Key decisions
- `display: "standalone"`, `start_url: "/tournaments"`
- `theme_color: "#1a1a1a"` (matches CSS primary), `background_color: "#ffffff"`
- SW disabled in development (`process.env.NODE_ENV === "development"`)
- `skipWaiting` + `clientsClaim` for immediate activation
- Icon generation via a Node script using `sharp`

### 5. Offline behavior

**Goal**: Public tournament pages (standings, pairings, players, crosstable) should be viewable offline for spectators/players. Arbiter actions (mutations) require network — no offline support needed.

**How it works**: The public pages at `/public/tournaments/[slugOrId]/*` are Server Components that render complete HTML. The SW caches these responses with **network-first** strategy — always tries fresh data, serves cached version when offline.

| Scenario | Behavior |
|----------|----------|
| **Public tournament pages** (previously visited) | Cached and available offline (network-first) |
| **Dashboard/arbiter pages** | Network-first, falls back to `/offline` page |
| **Never-visited pages** | `/offline` fallback page |
| **Static assets** (JS, CSS, fonts) | Cached (stale-while-revalidate) |
| **REST API mutations** | Require network — error toast on failure |

In `sw.ts`, add a custom runtime caching rule for `/public/tournaments/*` routes with `NetworkFirst` strategy and a dedicated cache name, so these are reliably cached for offline viewing.

## Verification
1. `npm run build` — should succeed and generate `public/sw.js`
2. `npm run start` — open in Chrome, check DevTools > Application > Manifest & Service Workers
3. Lighthouse PWA audit should pass installability checks
