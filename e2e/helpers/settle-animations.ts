import type { Page } from "@playwright/test";

/**
 * Resolve once every finite CSS transition / animation on the page has
 * finished. Call it before an axe scan.
 *
 * axe-core computes colour contrast from the rendered opacity, so a scan
 * that lands mid-transition reports a blended colour no user sees once the
 * page settles. Observed on /account/tokens: when the "Copied" toast arrives,
 * sonner collapses the older "Token created" toast behind it and fades its
 * content to opacity 0 over 400 ms (`[data-sonner-toast] > * { transition:
 * opacity 400ms }`); depending on the moment axe reported the same ink
 * #1c1c1a at 37 / 44 / 52 % opacity, i.e. contrast 2.25 / 2.71 / 3.4.
 *
 * Infinite animations (spinners, live-dot pulse) never finish and are
 * skipped. A transition that starts while we wait (a state change one frame
 * later) is picked up by the next pass. If finite animations keep starting
 * for five passes the page never settles, and the helper throws with the
 * list of animations still running instead of letting axe scan a blend.
 */
export async function waitForAnimationsToSettle(page: Page): Promise<void> {
  const stillRunning = await page.evaluate(async () => {
    const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
    const finiteRunning = () =>
      document.getAnimations().filter((a) => {
        if (a.playState !== "running") return false;
        const end = a.effect?.getComputedTiming().endTime;
        return typeof end === "number" && Number.isFinite(end);
      });
    for (let pass = 0; pass < 5; pass++) {
      await nextFrame();
      const running = finiteRunning();
      if (running.length === 0) return [];
      await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
    }
    await nextFrame();
    // Describe what is still animating so the failure names the culprit.
    return finiteRunning().map((a) => {
      const target = (a.effect as KeyframeEffect | null)?.target;
      const el = target
        ? `<${target.tagName.toLowerCase()}${target.id ? `#${target.id}` : ""}${
            target.getAttribute("class")
              ? `.${target.getAttribute("class")!.trim().split(/\s+/).slice(0, 3).join(".")}`
              : ""
          }>`
        : "(no target)";
      const name =
        (a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? a.id;
      return `${name || "animation"} on ${el}`;
    });
  });
  if (stillRunning.length > 0) {
    throw new Error(
      `waitForAnimationsToSettle: finite animations still running after 5 passes: ${stillRunning.join("; ")}`,
    );
  }
}
