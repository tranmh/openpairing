# OpenPairing2 — developer shortcuts.
#
# Thin wrappers around the npm scripts, Prisma and Docker Compose; package.json
# stays the source of truth. Run `make` (or `make help`) for the list.
#
# New machine (Ubuntu): make prereqs → log out/in → make setup → make doctor
#
# Variables you can override on the command line:
#   make test-scope DIR=src/lib/pairing
#   make migrate NAME=add_foo
#   make e2e ARGS="--grep kiosk"

SHELL := /bin/bash
.DEFAULT_GOAL := help

NPM     ?= npm
NPX     ?= npx
COMPOSE ?= docker compose
DB_SVC  ?= db

# Playwright 1.59 ships no browser builds for Ubuntu ≥ 25 and refuses to install
# there; the Ubuntu 24.04 builds and package list work. Used only as a retry
# when the plain install fails, so a newer Playwright that knows the release
# gets its own builds.
PW_FALLBACK := $(shell . /etc/os-release 2>/dev/null; \
  [ "$$ID" = ubuntu ] && [ "$${VERSION_ID%%.*}" -ge 25 ] 2>/dev/null && \
  echo PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-$$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/'))

# ─── Help ────────────────────────────────────────────────────────────────────

.PHONY: help
help: ## Show this help
	@awk 'BEGIN {FS = ":.*## "} \
	  /^# ─── / { sub(/^# ─── /, ""); sub(/ ─.*$$/, ""); printf "\n\033[1m%s\033[0m\n", $$0 } \
	  /^[a-zA-Z0-9_-]+:.*## / { printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

# ─── Setup ───────────────────────────────────────────────────────────────────

.PHONY: doctor prereqs setup install env engines browsers
doctor: ## Check this machine for every prerequisite, with a hint per missing piece
	@./scripts/doctor.sh

prereqs: ## Ubuntu: install system packages (Node, Java, Docker, Playwright libs) — uses sudo
	./scripts/prereqs-ubuntu.sh

setup: env install up generate migrate-deploy engines browsers ## First-time project setup (after make prereqs): .env, deps, DB, Prisma, engines, browsers

install: ## Install npm dependencies (npm ci)
	$(NPM) ci

env: ## Create .env from .env.example if missing
	@test -f .env || { cp .env.example .env && echo "Created .env from .env.example"; }

engines: ## Download pairing engines (bbpPairings + JaVaFo)
	$(NPM) run install-bbp
	$(NPM) run install-javafo

browsers: ## Download Playwright's Chromium (for make e2e / e2e-ui)
	$(NPX) playwright install chromium || { \
	  test -n "$(PW_FALLBACK)" && echo "Retrying with $(PW_FALLBACK)" && \
	  $(PW_FALLBACK) $(NPX) playwright install chromium; }

# ─── Develop ─────────────────────────────────────────────────────────────────

.PHONY: dev build start
dev: ## Start the dev server on localhost:3000
	$(NPM) run dev

build: ## Production build
	$(NPM) run build

start: ## Serve the production build
	$(NPM) run start

# ─── Quality ─────────────────────────────────────────────────────────────────

.PHONY: lint typecheck check
lint: ## ESLint
	$(NPM) run lint

typecheck: ## tsc --noEmit
	$(NPM) run typecheck

check: lint typecheck test ## Lint + typecheck + unit tests (pre-push gate)

# ─── Tests ───────────────────────────────────────────────────────────────────

.PHONY: test test-watch test-scope test-slow test-integration e2e e2e-api e2e-ui
test: ## Unit tests (vitest run)
	$(NPM) test

test-watch: ## Vitest in watch mode
	$(NPM) run test:watch

test-scope: ## Vitest scoped to a directory: make test-scope DIR=src/lib/pairing
	@test -n "$(DIR)" || { echo "usage: make test-scope DIR=src/lib/<area>"; exit 2; }
	$(NPX) vitest run $(DIR)

test-slow: ## Unit tests including slow ones
	$(NPM) run test:slow

test-integration: ## Integration tests (*.integration.test.ts, needs DB)
	$(NPM) run test:integration

e2e: ## Full Playwright suite (ARGS=… passed through)
	$(NPM) run test:e2e -- $(ARGS)

e2e-api: ## Playwright api project only
	$(NPM) run test:e2e:api -- $(ARGS)

e2e-ui: ## Playwright ui project only
	$(NPM) run test:e2e:ui -- $(ARGS)

# ─── Database ────────────────────────────────────────────────────────────────

.PHONY: up down logs psql generate migrate migrate-deploy migrate-status seed studio bootstrap-admin
up: ## Start PostgreSQL + MinIO (docker compose up -d)
	$(COMPOSE) up -d

down: ## Stop the compose services (data volumes kept)
	$(COMPOSE) down

logs: ## Follow compose logs
	$(COMPOSE) logs -f

psql: ## Open psql in the db container
	$(COMPOSE) exec $(DB_SVC) sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

generate: ## Regenerate the Prisma client
	$(NPX) prisma generate

migrate: ## Create + apply a dev migration: make migrate NAME=<name> (see prisma/CLAUDE.md first)
	@test -n "$(NAME)" || { echo "usage: make migrate NAME=<kebab_or_snake_name>"; exit 2; }
	$(NPX) prisma migrate dev --name $(NAME)

migrate-deploy: ## Apply pending migrations (no new migration)
	$(NPX) prisma migrate deploy

migrate-status: ## Show migration status
	$(NPX) prisma migrate status

seed: ## Seed the database
	$(NPM) run seed

studio: ## Open Prisma Studio
	$(NPX) prisma studio

bootstrap-admin: ## Create the initial admin user
	$(NPM) run bootstrap-admin

# ─── Housekeeping ────────────────────────────────────────────────────────────

.PHONY: clean
clean: ## Remove build output and test reports (.next, playwright reports)
	rm -rf .next playwright-report test-results
