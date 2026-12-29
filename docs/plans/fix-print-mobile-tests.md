# Fix 6 failing print-mobile.spec.ts UI tests

## Context

When running `--driver ui`, 6 tests in `e2e/tests/ui/print-mobile.spec.ts` fail. All fail with the same root cause: **`test.beforeAll` blocks call `createDriver(request, BASE_URL)` without passing `page`**, and when `E2E_DRIVER=ui`, the factory throws `"UI driver requires a Playwright page"`.

This is NOT a CSS/layout bug — it's a driver wiring issue. The `beforeAll` blocks only do data setup (create tournament, add players, run rounds) and should always use the API driver since `page` is not available in `beforeAll` scope.

## Fix

**File: `e2e/tests/ui/print-mobile.spec.ts`** — 3 `beforeAll` blocks at lines 101, 256, 439

Change each `beforeAll` to use `ApiDriver` directly instead of going through the factory:

```ts
// Before (breaks when E2E_DRIVER=ui):
test.beforeAll(async ({ request }) => {
    const driver = createDriver(request, BASE_URL);
    ...
});

// After (always uses API for data setup):
test.beforeAll(async ({ request }) => {
    const driver = new ApiDriver(request, BASE_URL);
    ...
});
```

This is correct because `beforeAll` is shared setup — it creates tournaments and data, not testing UI. The individual tests then use `page` for actual UI assertions.

### Changes
- Import `ApiDriver` at the top of the file
- Replace 3 `createDriver(request, BASE_URL)` calls in `beforeAll` blocks with `new ApiDriver(request, BASE_URL)`
- Remove the now-unused `createDriver` import and `DRIVER_TYPE` const (added in previous commit)

## Verification

```bash
BASE_URL=http://localhost:3002 bash ./e2e/run.sh --driver ui 2>&1 | grep -E '(failed|passed|skipped)'
# Expected: 0 failed, 1 skipped, 82 passed (or close)
```
