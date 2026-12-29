# Contributing to OpenPairing

## Bugs and proposals

Open an [issue](https://github.com/tranmh/openpairing/issues) and use the matching form. For a larger change, open an issue before writing code so that the approach can be agreed first.

Issues are public. Do not post personal data of players: remove or replace names, birth dates, email addresses and federation ids in screenshots and attached files.

Report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## How pull requests are handled

This repository is a snapshot mirror. Development happens in a private repository, and each release is published here as one commit on `main`.

1. You open a pull request here, and it is reviewed here.
2. If it is accepted, the maintainer applies the change to the private repository.
3. The change appears in the next published snapshot, whose commit credits you with a `Co-authored-by` line.
4. Your pull request is then **closed, not merged**. GitHub will not show it as merged, although the change is in.

Snapshots may contain unrelated changes to the same files, so you may be asked to rebase.

## Development set-up

See [README.md](README.md#development-set-up).

## Checks

A pull request must pass:

```bash
npx prisma generate
npx next typegen
npm run typecheck
npm run lint
npm test
npm run build
```

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) also runs `npm audit`, the integration tests against PostgreSQL, and a start-up test of the Docker image. `npm run build` does not check types, so run the typecheck separately.

## Conventions

The `CLAUDE.md` files are written as instructions for coding agents, but they also serve as the contributor guides. Read the root [CLAUDE.md](CLAUDE.md) and the one nearest to the code you change, for example:

- [src/lib/CLAUDE.md](src/lib/CLAUDE.md): business logic
- [src/lib/pairing/CLAUDE.md](src/lib/pairing/CLAUDE.md): pairings
- [src/lib/tiebreak/CLAUDE.md](src/lib/tiebreak/CLAUDE.md): tiebreaks
- [src/app/api/CLAUDE.md](src/app/api/CLAUDE.md): REST routes
- [src/components/CLAUDE.md](src/components/CLAUDE.md): user interface
- [prisma/CLAUDE.md](prisma/CLAUDE.md): database migrations
- [e2e/CLAUDE.md](e2e/CLAUDE.md): end-to-end tests

The rules that matter most often:

- **All seven tournament types.** A change to tournament set-up, pairings or rounds must cover `SWISS`, `ROUND_ROBIN`, `WAM`, `KNOCKOUT`, `SWISS_TEAM`, `RR_TEAM` and `KNOCKOUT_TEAM`, or explain in the pull request why a type is left out.
- **Translations.** Do not hard-code user-facing text. Write new keys in `messages/de.json` and `messages/en.json`, then add them to every other file in `messages/`. A test fails if any of the 31 locale files lacks a key.
- **Validation.** Validate input with Zod schemas; those of the entities are in `src/lib/validations/`.
- **Tests.** Put tests in `__tests__/` beside the source. Bug fixes should come with a test that fails without the fix.
- **Fixtures.** For file formats, `__tests__/fixtures/real/<producer>/` holds files from the actual producer, with a `README.md` naming source and date, and `crafted/` holds hand-made ones. **Do not add personal data of real persons**: replace names, ids and birth dates before the first commit. `scripts/pseudonymize-trf.ts` does this for SwissChess TRF exports.
- **Migrations.** For a Prisma migration, state in the pull request what happens to existing data, which locks it takes and for how long, and how to roll it back.

## Licensing of contributions

Contributions are accepted under the licence of the project, `AGPL-3.0-only` (inbound = outbound). You keep the copyright to your work.

Every commit must be signed off under the [Developer Certificate of Origin 1.1](https://developercertificate.org). With the sign-off you certify that you wrote the change or otherwise have the right to submit it under this licence. Use `git commit -s`, which adds this line with your name and email address:

```
Signed-off-by: Your Name <you@example.org>
```

If you include third-party code or data, name its source and licence in the pull request and add it to [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## AI-assisted contributions

Contributions written with AI tools are welcome. You are responsible for what you submit: review it, understand it, and run the checks above yourself before opening the pull request.
