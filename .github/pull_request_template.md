## Summary

<!-- What and why. One paragraph max. -->

## Test plan

- [ ] `npm test` passes
- [ ] `npm run lint` is clean (no new errors on touched files)
- [ ] `npm run build` is clean
- [ ] Every commit is signed off under the [DCO](https://developercertificate.org) (`git commit -s`)

### UI-touching PRs only

- [ ] Screenshots at 375 / 768 / 1280 px in DE and EN
- [ ] Manual checklist run through the relevant `docs/qa/*.md` doc
- [ ] axe DevTools shows 0 WCAG 2 A/AA violations on touched pages
- [ ] No new hardcoded strings outside `t()` calls
- [ ] Keyboard-only walk through the new UI: Tab order is sensible, focus-visible rings present

### Migration / schema PRs

- [ ] `prisma migrate dev` applies cleanly on a fresh DB
- [ ] Existing seed (`npm run seed`) still runs without errors
- [ ] No backwards-incompatible changes to public API shapes
