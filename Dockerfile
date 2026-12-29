FROM node:22-trixie-slim AS base

# --- Dependencies ---
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY prisma ./prisma/
RUN npm ci

# --- Build ---
FROM base AS builder
RUN apt-get update && apt-get install -y --no-install-recommends \
    tar openjdk-21-jdk-headless \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
# sharp's WebAssembly fallback (9 MB): the image's npm installs it beside the
# native build (its lockfile entry names no cpu), and Next traces it into the
# standalone output. outputFileTracingExcludes cannot stop that, it does not
# reach the instrumentation trace. This stage only: the runner copies the
# complete node_modules from `deps`.
RUN rm -rf node_modules/@img/sharp-wasm32
COPY . .
RUN npx prisma generate && npm run build

# The standalone output must hold only what the server needs: a path computed
# at run time in a traced module copies the whole project into it (finding 32
# of docs/plans/offline-single-binary.md). Fails the image build if so.
RUN node scripts/check-standalone.mjs .next/standalone

# Download pairing engine binaries (tar needed for bbpPairings extraction)
RUN npm run install-bbp && npm run install-javafo

# Compile JaVaFoDaemon so the runner only needs JRE
RUN javac -encoding UTF-8 src/lib/pairing/JaVaFoDaemon.java

# --- Production ---
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production

# JRE for JaVaFo pairing engine (JaVaFoDaemon.class pre-compiled in builder).
# postgresql-client provides pg_dump for the manual DB-backup admin job
# (src/lib/jobs/db-backup.ts).
RUN apt-get update && apt-get install -y --no-install-recommends \
    openjdk-21-jre-headless postgresql-client \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --system --gid 1001 nodejs && \
    useradd --system --uid 1001 --gid nodejs nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/messages ./messages
COPY --from=builder /app/bin ./bin
COPY --from=builder /app/src/lib/pairing/JaVaFoDaemon.java ./src/lib/pairing/JaVaFoDaemon.java
COPY --from=builder /app/src/lib/pairing/JaVaFoDaemon.class ./src/lib/pairing/JaVaFoDaemon.class

# Full node_modules for Prisma CLI (migrate deploy at startup)
COPY --from=deps /app/node_modules ./node_modules

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# Validate DATABASE_URL, run migration as root, then drop to nextjs for the server
CMD ["sh", "-c", "test -n \"$DATABASE_URL\" || { echo 'ERROR: DATABASE_URL is not set'; exit 1; } && npx prisma migrate deploy && exec su -s /bin/sh nextjs -c 'node server.js'"]
