# Traffic analytics: Caddy access logs + self-hosted Umami

Motivation (2026-08-26): Cloudflare reported ~91k "unique visitors"/month with
no way to tell humans from bots. Even Caddy's error-only logs showed the
traffic to be crawler-dominated (meta-webindexer, Claude-SearchBot,
Amzn-SearchBot, SemrushBot, MJ12bot, python-httpx scripts, leakix scanner)
sweeping the public FIDE player pages — hundreds of thousands of crawlable
URLs since the FIDE import. Cloudflare's number is effectively unique IPs, and
crawler fleets have huge IP pools.

Two measurement layers, deliberately different:

| Layer | Sees | Answers |
|---|---|---|
| Caddy JSON access log + GoAccess | every request, bots included | "is it all bots?", top paths, user agents, status codes |
| Umami (client-side script) | real browsers executing JS | what humans actually do: pages, referrers, countries, devices |

The gap between the two is the measured bot share. Both keep all data on our
own box (GDPR: Datenschutz sections 2 and 8 were updated in all 31 locales —
server logs deleted after 14 days at the latest, Umami cookie-less/anonymous).

## What was added

- **Caddyfile**: `(accesslog)` snippet — JSON access log to the `caddy_logs`
  volume, rotation `roll_size 100MiB / roll_keep 3 / roll_keep_for 336h`
  (= 14 days; keep in sync with `legal.datenschutz.s2Content` if changed).
  Imported by both `openpairing.org` blocks. New `analytics.openpairing.org`
  site (+ http:// counterpart) proxying to `umami:3000`.
- **docker-compose.yml**: `umami` service (prod profile,
  `ghcr.io/umami-software/umami:3.3.1`, 512 MB cap) using a separate `umami`
  database in the existing Postgres container; `caddy_logs` volume mounted
  into Caddy at `/var/log/caddy`.
- **src/app/layout.tsx**: injects the Umami `<Script>` only when
  `UMAMI_SCRIPT_URL` **and** `UMAMI_WEBSITE_ID` are set — read at request time
  on the server (NOT `NEXT_PUBLIC_*`: the image is built on the dev machine,
  build-time inlining would bake dev values into the prod image).
- **scripts/traffic-report.sh**: pulls a GoAccess HTML report of the prod
  access logs to a local file.
- **messages/*.json**: Datenschutz s2 (server logs) + s8 (Umami) amended in
  all 31 locales.

## Env vars (prod `.env`; all optional — nothing breaks when unset)

- `UMAMI_APP_SECRET` — random string, session-token hashing for the Umami
  dashboard.
- `UMAMI_TWO_FACTOR_ENCRYPTION_KEY` — 64-char hex (`openssl rand -hex 32`),
  only exercised if a dashboard user enables 2FA.
- `UMAMI_SCRIPT_URL` — `https://analytics.openpairing.org/script.js`.
- `UMAMI_WEBSITE_ID` — UUID from the Umami dashboard (see rollout step 4).

## Rollout

1. **Done ahead of deploy (2026-08-26)**: `CREATE DATABASE umami` on
   `openpairing2_db` (Umami migrates its own schema on first boot);
   `UMAMI_APP_SECRET`, `UMAMI_TWO_FACTOR_ENCRYPTION_KEY` and
   `UMAMI_SCRIPT_URL` appended to prod `.env`.
2. **Manual, Cloudflare dashboard**: add DNS record `analytics` →
   <server IP>, proxied (same as `pgnize`). Without it, Umami is simply
   unreachable from outside; nothing else degrades.
3. `scripts/deploy.sh` — rolls Caddy (new config + volume) and starts Umami.
4. **Once, Umami dashboard** (`https://analytics.openpairing.org`): log in
   `admin` / `umami`, **change the password immediately**, add website
   `openpairing.org`, copy its Website ID → set `UMAMI_WEBSITE_ID` in prod
   `.env` → `docker compose --profile prod up -d app` (env is injected at
   container creation). The tracking script appears on all pages after that.

## Ops

- Traffic report (bots included): `scripts/traffic-report.sh` → HTML report in
  `/tmp/openpairing-traffic-report.html`.
- Disk math: logs are capped at ~300 MB (3×100 MiB) on a box that runs ~88%
  full — if `/` gets tight, shrink `roll_keep` first.
- Umami's tables live in the `umami` database, which is NOT covered by the
  daily dump (`PGDATABASE=openpairing2`). Analytics data is treated as
  expendable — acceptable loss on restore. If that ever changes, add a second
  dump target.
- Rollback: unset `UMAMI_*` in `.env` and `docker compose --profile prod up -d
  app` removes the tracking script; `docker compose rm -sf umami` stops
  collection; dropping the `log` directive from the Caddyfile stops access
  logging.
