/**
 * Decide what a debounced search input should do when the parent's value
 * changes.
 *
 * The naive "controlled input mirroring parent" pattern eats characters
 * while the user is still typing:
 *
 *   1. user types "Ber"
 *   2. debounce fires → onChange("Ber") → parent re-renders with value="Ber"
 *   3. user types "l" (local is now "Berl") **while** parent is mid-render
 *   4. naive sync `setLocal(parent)` runs because parent.q changed, clobbering
 *      "Berl" back to "Ber"
 *
 * Fix: keep a ref to the last value we pushed up. When the parent's value
 * matches that ref, it's just our own debounced echo coming back — leave
 * local alone. When it diverges, it's a real external change (filter
 * reset, browser back, deep-link) so adopt it.
 *
 * This module exposes the decision as a pure function so the rule is
 * unit-testable without a DOM.
 */

export interface ReconcileInput {
  /** Current local input value the user is actively editing. */
  local: string;
  /** Parent-driven canonical value (typically derived from the URL). */
  parent: string;
  /** The value we most recently pushed up via onChange (debounced). */
  lastPushed: string;
}

export interface ReconcileResult {
  /** What the local input should display after this render. */
  local: string;
  /** What the lastPushed ref should hold after this render. */
  lastPushed: string;
}

/**
 * @returns `null` when nothing needs to change — caller should skip the state
 *   and ref updates entirely. Otherwise the new local + lastPushed values.
 */
export function reconcileSearchInput(input: ReconcileInput): ReconcileResult | null {
  const { local, parent, lastPushed } = input;

  if (parent === lastPushed) {
    // Parent is echoing our own debounced push back. Don't disturb the user.
    return null;
  }

  if (parent === local) {
    // Parent diverged from lastPushed but matches local already (e.g. URL
    // change kicked off by something else that already lined up with what
    // the user has). Re-anchor lastPushed but don't re-set local.
    return { local, lastPushed: parent };
  }

  // External change — adopt the parent value and reset the baseline.
  return { local: parent, lastPushed: parent };
}
