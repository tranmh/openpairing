/**
 * Refactor parity — the guided create flow (TournamentWizard): an individual
 * and a team tournament end to end (POST /api/tournaments), "Next" blocked on
 * an invalid round count, and values surviving Back / Next.
 *
 * With PARITY_DUMP_DIR set, the normalised request bodies are written there
 * so the runs against two servers can be diffed byte for byte.
 *
 * See parity-helpers.ts for how these specs are run.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { uniqueId } from "../../../helpers/unique-id";
import { dumpForParity, openPage, pinEnglish, recordMutations, toCaptured, type CapturedRequest } from "./parity-helpers";

function stepTitle(page: Page, title: string) {
  return page.locator(".bg-form-card h4", { hasText: new RegExp(`^${title}$`) });
}

const next = (page: Page) => page.getByRole("button", { name: "Next", exact: true }).click();
const back = (page: Page) => page.getByRole("button", { name: "Back", exact: true }).click();
const createButton = (page: Page) => page.getByRole("button", { name: "Create tournament", exact: true });

/**
 * Records, inside the page, every mutating `/api/` call the moment `fetch()`
 * is invoked (the wizard's requests all go through `apiFetch` → global fetch).
 * Unlike `recordMutations` (Playwright's network events, delivered
 * asynchronously over CDP), this log is written synchronously in the page, so
 * `pageMutations` can read it deterministically.
 */
async function spyOnPageMutations(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __wizardMutations: string[] };
    w.__wizardMutations = [];
    const original = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      const path = new URL(url, window.location.href).pathname;
      if (method !== "GET" && path.startsWith("/api/") && !path.startsWith("/api/auth/")) {
        w.__wizardMutations.push(`${method} ${path}`);
      }
      return original(input, init);
    };
  });
}

/**
 * The page's mutation log after every submit already triggered has reached
 * `fetch()`. A form submission runs RHF's handleSubmit → zodResolver
 * (parseAsync) → onSubmit → apiFetch → fetch() entirely on promise
 * continuations, i.e. microtasks of the event that submitted. Resolving from
 * a setTimeout(0) callback means that task's microtasks have all drained, so a
 * stray create would already be in the log — no fixed sleep needed.
 */
function pageMutations(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve) =>
        setTimeout(() => resolve([...(window as unknown as { __wizardMutations: string[] }).__wizardMutations]), 0),
      ),
  );
}

const CREATE = "POST /api/tournaments";

/**
 * Leaves the scoring step with "Next", checks that this lands on Review
 * without sending anything, then creates the tournament and returns the POST.
 *
 * Follow-up 13b: "Next" and "Create tournament" used to be one DOM <button>
 * whose `type` flipped to "submit" when the step index reached Review. In
 * Chromium the async goNext() committed that flip inside the click's
 * microtask checkpoint, before the button's activation behaviour ran, so the
 * click that left Scoring submitted the form at once.
 */
async function nextFromScoringAndCreate(page: Page, mutations: CapturedRequest[]): Promise<CapturedRequest> {
  const before = mutations.length;
  await next(page);
  await expect(stepTitle(page, "Review & create")).toBeVisible();
  // Deterministic: a stray submit from that click would already be logged.
  expect(await pageMutations(page)).toEqual([]);
  expect(mutations).toHaveLength(before);
  await expect(stepTitle(page, "Review & create")).toBeVisible();

  const pending = page.waitForRequest(
    (r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/tournaments",
    { timeout: 60_000 },
  );
  await createButton(page).click();
  return toCaptured(await pending);
}

/** The redirect to the created tournament's page (not /tournaments/new). */
function waitForCreatedTournament(page: Page) {
  return page.waitForURL(
    (u) => /^\/tournaments\/[^/]+$/.test(u.pathname) && u.pathname !== "/tournaments/new",
    { timeout: 60_000 },
  );
}

async function openWizard(page: Page) {
  await openPage(page, "/tournaments/new", () => stepTitle(page, "Tournament type"));
}

test.describe("Refactor parity — tournament wizard", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL, page }) => {
    await pinEnglish(context, baseURL);
    await spyOnPageMutations(page);
  });

  test("SWISS: invalid rounds block Next, values survive Back/Next, create posts the form", async ({ arbiter, page }) => {
    void arbiter; // the fixture registers and logs in the arbiter
    const name = `Parity Wizard ${uniqueId()}`;
    const mutations = recordMutations(page);
    await openWizard(page);

    await page.getByRole("button", { name: /^Swiss System(?! for Teams)/ }).click();
    await expect(page.getByRole("button", { name: /^Swiss System(?! for Teams)/ })).toHaveAttribute("aria-pressed", "true");
    await next(page);

    await expect(stepTitle(page, "Basics")).toBeVisible();
    await page.locator("#name").fill(name);
    await page.locator("#location").fill("Graz");
    await next(page);

    await expect(stepTitle(page, "Format & rounds")).toBeVisible();
    await page.locator("#rounds").fill("0");
    await next(page);
    // Still on the format step, with the field error shown.
    await expect(stepTitle(page, "Format & rounds")).toBeVisible();
    const roundsError = page.locator("#rounds").locator("xpath=following-sibling::p[1]");
    await expect(roundsError).toBeVisible();
    await expect(roundsError).toHaveText("Too small: expected number to be >=1");
    dumpForParity("wizard-rounds-error", await roundsError.innerText(), {});
    await page.locator("#rounds").fill("6");
    await next(page);

    await expect(stepTitle(page, "Scoring & rating")).toBeVisible();
    await back(page);
    await expect(page.locator("#rounds")).toHaveValue("6");
    await back(page);
    await expect(page.locator("#name")).toHaveValue(name);
    await expect(page.locator("#location")).toHaveValue("Graz");
    await next(page);
    await next(page);
    await expect(stepTitle(page, "Scoring & rating")).toBeVisible();
    expect(mutations).toEqual([]);

    const req = await nextFromScoringAndCreate(page, mutations);
    expect(mutations).toHaveLength(1);
    const body = req.body as Record<string, unknown>;
    expect(body).toMatchObject({ name, location: "Graz", type: "SWISS", rounds: 6 });
    dumpForParity("wizard-swiss-post", body, { [name]: "<name>" });

    await waitForCreatedTournament(page);
  });

  test("SWISS_TEAM: the board count is seeded, edited and posted", async ({ arbiter, page }) => {
    void arbiter; // the fixture registers and logs in the arbiter
    const name = `Parity Team Wizard ${uniqueId()}`;
    const mutations = recordMutations(page);
    await openWizard(page);

    await page.getByRole("button", { name: /^Swiss System for Teams/ }).click();
    await expect(page.getByRole("button", { name: /^Swiss System for Teams/ })).toHaveAttribute("aria-pressed", "true");
    await next(page);
    await page.locator("#name").fill(name);
    await next(page);

    await expect(stepTitle(page, "Format & rounds")).toBeVisible();
    await expect(page.locator("#boardCount")).toHaveValue("4");
    await page.locator("#boardCount").fill("6");
    await page.locator("#rounds").fill("5");
    await next(page);

    await expect(stepTitle(page, "Scoring & rating")).toBeVisible();
    const req = await nextFromScoringAndCreate(page, mutations);
    expect(mutations).toHaveLength(1);
    const body = req.body as Record<string, unknown>;
    expect(body).toMatchObject({ name, type: "SWISS_TEAM", boardCount: 6, rounds: 5 });
    dumpForParity("wizard-swiss-team-post", body, { [name]: "<name>" });
    await waitForCreatedTournament(page);
  });

  test("Next on the scoring step shows the review without sending anything", async ({ arbiter, page }) => {
    void arbiter; // the fixture registers and logs in the arbiter
    const mutations = recordMutations(page);
    await openWizard(page);
    await page.getByRole("button", { name: /^Swiss System(?! for Teams)/ }).click();
    await next(page);
    await page.locator("#name").fill(`Parity Wizard ${uniqueId()}`);
    await next(page);
    await next(page);
    await expect(stepTitle(page, "Scoring & rating")).toBeVisible();
    await next(page);
    await expect(stepTitle(page, "Review & create")).toBeVisible();
    expect(await pageMutations(page)).toEqual([]);
    expect(mutations).toEqual([]);
    await expect(stepTitle(page, "Review & create")).toBeVisible();
  });

  test("multi-stage preset: Next on the scoring step shows the review, create posts once", async ({ arbiter, page }) => {
    void arbiter; // the fixture registers and logs in the arbiter
    const name = `Parity Pipeline Wizard ${uniqueId()}`;
    const mutations = recordMutations(page);
    await openWizard(page);
    await page.getByRole("button", { name: /^Multi-stage/ }).click();
    await expect(page.getByRole("button", { name: /^Multi-stage/ })).toHaveAttribute("aria-pressed", "true");
    await next(page);
    await page.locator("#name").fill(name);
    await next(page);

    await expect(stepTitle(page, "Stage pipeline")).toBeVisible();
    await page.getByRole("button", { name: /^Qualifier \+ final round/ }).click();
    // `exact`: "Rounds" also matches the suggestion panel's "Available rounds".
    await page.getByLabel("Rounds", { exact: true }).first().fill("2");
    await page.getByLabel("Qualifiers").fill("4");
    await next(page);

    await expect(stepTitle(page, "Scoring & rating")).toBeVisible();
    expect(mutations).toEqual([]);
    const req = await nextFromScoringAndCreate(page, mutations);
    const body = req.body as Record<string, unknown>;
    // Tournament.rounds is the pipeline's sum: 2 Swiss rounds + a 4-slot bracket (2).
    expect(body).toMatchObject({ name, type: "SWISS", rounds: 4 });
    await waitForCreatedTournament(page);

    // The preset's stages are named in the arbiter's locale (English here), not
    // in German: stage 0 is PATCHed onto the implicit stage, stage 1 POSTed.
    const stageWrites = () =>
      mutations
        .filter((m) => /^\/api\/tournaments\/[^/]+\/stages(\/[^/]+)?$/.test(m.path))
        .map((m) => `${m.method} ${(m.body as { name?: string } | undefined)?.name}`);
    await expect.poll(stageWrites).toEqual(["PATCH Qualifier", "POST Knockout stage"]);
  });
});

/** The wizard paths the double-click and Enter tests walk. */
type WizardPath = {
  label: string;
  card: RegExp;
  /** Fills what the format / pipeline step needs to be valid. */
  format?: (page: Page) => Promise<void>;
  multiStage?: boolean;
};

const INDIVIDUAL: WizardPath = { label: "SWISS", card: /^Swiss System(?! for Teams)/ };
const TEAM: WizardPath = { label: "SWISS_TEAM", card: /^Swiss System for Teams/ };
const MULTI_STAGE: WizardPath = {
  label: "multi-stage preset",
  card: /^Multi-stage/,
  multiStage: true,
  format: async (page) => {
    await page.getByRole("button", { name: /^Qualifier \+ final round/ }).click();
    // `exact`: "Rounds" also matches the suggestion panel's "Available rounds".
    await page.getByLabel("Rounds", { exact: true }).first().fill("2");
    await page.getByLabel("Qualifiers").fill("4");
  },
};

/** Type → Basics → Format/Pipeline → Scoring, with Next clicked once per step. */
async function reachScoring(page: Page, path: WizardPath, name: string) {
  await openWizard(page);
  await page.getByRole("button", { name: path.card }).click();
  await expect(page.getByRole("button", { name: path.card })).toHaveAttribute("aria-pressed", "true");
  await next(page);
  await expect(stepTitle(page, "Basics")).toBeVisible();
  await page.locator("#name").fill(name);
  await next(page);
  await expect(stepTitle(page, path.multiStage ? "Stage pipeline" : "Format & rounds")).toBeVisible();
  await path.format?.(page);
  await next(page);
  await expect(stepTitle(page, "Scoring & rating")).toBeVisible();
}

/** Every create POST the page has sent, once the redirect has happened. */
async function createsAfterRedirect(page: Page): Promise<string[]> {
  await waitForCreatedTournament(page);
  return (await pageMutations(page)).filter((m) => m === CREATE);
}

test.describe("Refactor parity — tournament wizard: double-click and keyboard", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL, page }) => {
    await pinEnglish(context, baseURL);
    await spyOnPageMutations(page);
  });

  /*
   * The first click of a double-click on Next leaves Scoring and mounts Create
   * at the same position; the second click lands on Create. It must not
   * create the tournament — the arbiter has not seen Review yet. Two paces:
   * Playwright's `dblclick()` (both presses back to back, machine speed) and a
   * human one, whose second press comes after Review has rendered but well
   * inside the double-click interval of Create's mount (REPEAT_CLICK_MS,
   * 500 ms; the press follows the visibility check at once), so the browser
   * reports it as click 2 of the pair (`detail` 2) and Create cancels it. Create
   * itself must still work afterwards: a single click, Enter and Space each
   * post exactly once.
   */
  const doubleClicks: [string, (page: Page) => Promise<void>][] = [
    ["dblclick()", (page) => page.getByRole("button", { name: "Next", exact: true }).dblclick()],
    ["a human double-click", async (page) => {
      // Press 1 (leaves the mouse on Next's centre), then press 2 of the same
      // pair at the same spot as soon as Create has replaced Next there.
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(createButton(page)).toBeVisible();
      await page.mouse.down({ clickCount: 2 });
      await page.mouse.up({ clickCount: 2 });
    }],
  ];
  const activations: [WizardPath, string, (page: Page) => Promise<void>][] = [
    [INDIVIDUAL, "a single click", (page) => createButton(page).click()],
    [TEAM, "Enter", async (page) => {
      await createButton(page).focus();
      await page.keyboard.press("Enter");
    }],
    [MULTI_STAGE, "Space", async (page) => {
      await createButton(page).focus();
      await page.keyboard.press("Space");
    }],
  ];
  for (const [path, how, activate] of activations) {
    for (const [pace, doubleClickNext] of doubleClicks) {
      test(`${path.label}: ${pace} on Next at Scoring shows the review; ${how} on Create posts once`, async ({ arbiter, page }) => {
        void arbiter; // the fixture registers and logs in the arbiter
        await reachScoring(page, path, `Parity Dblclick ${uniqueId()}`);
        expect(await pageMutations(page)).toEqual([]);

        await doubleClickNext(page);
        await expect(stepTitle(page, "Review & create")).toBeVisible();
        expect(await pageMutations(page)).toEqual([]);
        await expect(stepTitle(page, "Review & create")).toBeVisible();

        await activate(page);
        expect(await createsAfterRedirect(page)).toEqual([CREATE]);
      });
    }
  }

  // The second click of a double-click on Create must not post again.
  for (const path of [INDIVIDUAL, TEAM]) {
    test(`${path.label}: double-click on Create posts once`, async ({ arbiter, page }) => {
      void arbiter; // the fixture registers and logs in the arbiter
      await reachScoring(page, path, `Parity Dblclick Create ${uniqueId()}`);
      await next(page);
      await expect(stepTitle(page, "Review & create")).toBeVisible();
      await createButton(page).dblclick();
      expect(await createsAfterRedirect(page)).toEqual([CREATE]);
    });
  }

  /*
   * R3 (second review of 13b): Create used to cancel every click counted as
   * the second (or third) of a sequence, so a deliberate fast Next → Create —
   * the press on Create landing within the OS double-click interval of the
   * one on Next — was swallowed without feedback, and each rapid retry only
   * raised the count. Once Review has been on screen for longer than a
   * double-click interval, a click on Create creates whatever its count.
   */
  for (const path of [INDIVIDUAL, TEAM]) {
    test(`${path.label}: a click counted as click 2 on Create, after Review has been visible a moment, posts once`, async ({ arbiter, page }) => {
      void arbiter; // the fixture registers and logs in the arbiter
      await reachScoring(page, path, `Parity Late Click Create ${uniqueId()}`);
      await next(page);
      await expect(stepTitle(page, "Review & create")).toBeVisible();
      await createButton(page).hover();
      // Let more than a double-click interval (500 ms) pass since Create
      // mounted — the time on screen is what this test is about.
      const shownAt = await page.evaluate(() => performance.now());
      await page.waitForFunction((t) => performance.now() - t > 700, shownAt);
      expect(await pageMutations(page)).toEqual([]);

      await page.mouse.down({ clickCount: 2 });
      await page.mouse.up({ clickCount: 2 });
      expect(await createsAfterRedirect(page)).toEqual([CREATE]);
    });
  }
});

const ROUND_ROBIN: WizardPath = { label: "ROUND_ROBIN", card: /^Round Robin(?! for Teams)/ };
const WAM: WizardPath = {
  label: "WAM",
  card: /^WAM Tournament/,
  format: (page) => page.locator("#boardCount").fill("4"),
};
const KNOCKOUT: WizardPath = { label: "KNOCKOUT", card: /^Knockout(?! for Teams)/ };
const RR_TEAM: WizardPath = { label: "RR_TEAM", card: /^Round Robin for Teams/ };
const KNOCKOUT_TEAM: WizardPath = { label: "KNOCKOUT_TEAM", card: /^Knockout for Teams/ };

/** All seven tournament types plus the multi-stage preset. */
const ALL_PATHS = [INDIVIDUAL, ROUND_ROBIN, WAM, KNOCKOUT, TEAM, RR_TEAM, KNOCKOUT_TEAM, MULTI_STAGE];

/**
 * The text-like inputs (the ones Enter can implicitly submit from) a user can
 * focus on the current step, with a label for assertion messages.
 */
async function enterableFields(page: Page) {
  const textLike = ["", "text", "search", "url", "tel", "email", "password", "date", "month", "week", "time", "datetime-local", "number"];
  const all = page.locator("form > .bg-form-card input:visible");
  const fields: { locator: ReturnType<Page["locator"]>; label: string }[] = [];
  for (let i = 0; i < (await all.count()); i++) {
    const field = all.nth(i);
    if (!textLike.includes((await field.getAttribute("type")) ?? "")) continue;
    // Base UI's Select keeps a hidden, unfocusable text input per select.
    if ((await field.getAttribute("aria-hidden")) === "true" || (await field.getAttribute("tabindex")) === "-1") continue;
    fields.push({ locator: field, label: (await field.getAttribute("id")) || `input #${i}` });
  }
  return fields;
}

/** Walks every step to Review, running `onStep` on each step before Review. */
async function walkSteps(page: Page, path: WizardPath, onStep: (title: string) => Promise<void>) {
  await openWizard(page);
  await page.getByRole("button", { name: path.card }).click();
  await expect(page.getByRole("button", { name: path.card })).toHaveAttribute("aria-pressed", "true");
  const titles = ["Tournament type", "Basics", path.multiStage ? "Stage pipeline" : "Format & rounds", "Scoring & rating"];
  for (const [index, title] of titles.entries()) {
    await expect(stepTitle(page, title)).toBeVisible();
    if (title === "Basics") await page.locator("#name").fill(`Parity Enter ${uniqueId()}`);
    if (index === 2) await path.format?.(page);
    await onStep(title);
    await next(page);
  }
  await expect(stepTitle(page, "Review & create")).toBeVisible();
  expect(await pageMutations(page)).toEqual([]);
}

test.describe("Refactor parity — tournament wizard: Enter and form submission", () => {
  test.skip(process.env.E2E_DRIVER !== "ui", "UI test requires E2E_DRIVER=ui");
  test.beforeEach(async ({ context, baseURL, page }) => {
    await pinEnglish(context, baseURL);
    await spyOnPageMutations(page);
  });

  /*
   * Implicit submission: a step before Review has no submit button, so Enter
   * in a text field submits the form only if the form has exactly one field
   * that blocks implicit submission. No step has: every step that has a
   * focusable field has several, and Base UI's Select adds a hidden text
   * input per select (the knockout scoring step's lone `#federation` comes
   * with four of them). Pins that Enter in every field of every step neither
   * posts nor moves the step.
   */
  for (const path of ALL_PATHS) {
    test(`${path.label}: Enter in any field of a step before Review sends nothing and keeps the step`, async ({ arbiter, page }) => {
      void arbiter; // the fixture registers and logs in the arbiter
      await walkSteps(page, path, async (title) => {
        for (const field of await enterableFields(page)) {
          await field.locator.press("Enter");
          expect(await pageMutations(page), `Enter in ${field.label} on "${title}"`).toEqual([]);
          await expect(stepTitle(page, title)).toBeVisible();
        }
      });
    });
  }

  /*
   * The pins above hold only because no step happens to have exactly one
   * field that blocks implicit submission — one fewer Base UI select on the
   * knockout scoring step and Enter in #federation would submit. Submitting
   * the form on a step before Review must never create, however it is
   * submitted: requestSubmit() is that same submission (the submit event,
   * no submitter) without depending on the field count.
   */
  for (const path of ALL_PATHS) {
    test(`${path.label}: submitting the form on a step before Review sends nothing and keeps the step`, async ({ arbiter, page }) => {
      void arbiter; // the fixture registers and logs in the arbiter
      await walkSteps(page, path, async (title) => {
        await page.locator("form").evaluate((form) => (form as HTMLFormElement).requestSubmit());
        expect(await pageMutations(page), `form submitted on "${title}"`).toEqual([]);
        await expect(stepTitle(page, title)).toBeVisible();
      });
    });
  }
});
