# Streaming 5xx: `controller[kState].transformAlgorithm is not a function`

> **Status: DOCUMENTED — no application code change.** This is an upstream
> Next.js/Node webstreams issue, not a bug in our render code. The recommended
> remediation is a dependency/runtime patch upgrade plus monitoring.

## Symptom

Two `HTTP_5XX` admin alerts (via `onRequestError` in `src/instrumentation.ts`)
during the live Göppingen blitz on 2026-05-29:

```
GET /public/tournaments/gp-blitz-open-2026/pairings?round=5   2026-05-29T19:32:32.838Z
GET /public/tournaments/gp-blitz-open-2026/pairings?round=4   2026-05-29T19:32:32.846Z

TypeError: controller[kState].transformAlgorithm is not a function
    at transformStreamDefaultControllerPerformTransform (node:internal/webstreams/transformstream:527:37)
    at node:internal/webstreams/transformstream:568:16
    at process.processTicksAndRejections (node:internal/process/task_queues:103:5)
```

## Root cause

`controller[kState].transformAlgorithm is not a function` is a known
Next.js/Node bug in the **RSC/SSR streaming layer**, not in our page code. Next
streams server-rendered output through a Node `TransformStream`; when a client
**aborts the request mid-stream** (or under heavy concurrent load) the stream's
internal controller state is torn down while a transform is still in flight, and
Node throws this `TypeError`. Next surfaces it through `onRequestError`, so it is
reported as a server 5xx even though no server logic failed.

References:
- Next.js discussion #75995 — <https://github.com/vercel/next.js/discussions/75995>
- Next.js issue #75994 — <https://github.com/vercel/next.js/issues/75994>
- Next.js issue #68319 (`NodeJS ^20.16 kState issue`) — <https://github.com/vercel/next.js/issues/68319>

## Why it is not our pairings code

- The pairings render path
  (`src/app/public/tournaments/[slugOrId]/pairings/page.tsx`) does only Prisma
  queries + `getTranslations` + JSX. It constructs no stream — `grep` for
  `TransformStream`/`pipeThrough`/`ReadableStream` across the render path is
  empty (the only app streams are the admin SSE job route and the gzip backup
  job, neither on this path).
- The two alerts fired **8 ms apart** on adjacent rounds (4 and 5) — the exact
  signature of one viewer rapidly tapping the round selector during a live blitz
  and aborting the in-flight round-4 stream as the round-5 request starts.
- We already run **`node:22-trixie-slim`** (Debian/glibc) — see `Dockerfile:1`.
  This rules out the `node:22-alpine`/musl variant of the bug that several
  upstream reports hit; ours is the abort-under-load variant.

## Recommended actions

1. **Upgrade Next.js** to the latest 16.x patch and **Node** to the latest 22.x
   patch. Both ship webstreams/streaming fixes; this is the only durable fix
   since the defect is upstream. We are currently on Next `16.2.6` / Node
   `22.22.2`.
2. **Monitor recurrence** after the upgrade. Treat these specific aborted-stream
   `TransformStream` errors as **benign client-abort artifacts**, not server
   faults — they do not correspond to a failed render of correct data.
3. **Optional follow-up (not done here):** classify benign aborted-stream errors
   in `onRequestError` (`src/instrumentation.ts`) so they stop generating false
   `HTTP_5XX` admin emails — e.g. skip `notifyAdmin` when the error is a
   `TypeError` whose message includes `transformAlgorithm is not a function` (or
   the request was aborted). This was deliberately deferred per the bug-fix
   decision to document-only; revisit if alert noise persists after the upgrade.
