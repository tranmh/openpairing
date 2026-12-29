/**
 * Unpack progress on the console (docs/plans/offline-single-binary.md,
 * Phase 2, finding 28): the first start of a version unpacks thousands of
 * files (on Windows, each one scanned by the antivirus: 20+ s).
 *
 * - A terminal (a console window): one line, rewritten in place (`\r`) at
 *   most every `TTY_INTERVAL_MS`, ended with a newline when done.
 * - Anything else (a log file, a pipe): a plain line at each further
 *   `PLAIN_STEP_PERCENT`, so the file stays short and readable.
 */

export const TTY_INTERVAL_MS = 250;
export const PLAIN_STEP_PERCENT = 10;

export interface ProgressDeps {
  write(text: string): void;
  isTTY: boolean;
  now(): number;
  line(percent: number, done: number, total: number): string;
}

export class UnpackProgress {
  private lastAt = -Infinity;
  private lastPercent = -1;
  private shown = false;
  private width = 0;

  constructor(private readonly deps: ProgressDeps) {}

  update(done: number, total: number): void {
    const percent = total > 0 ? Math.min(100, Math.floor((done * 100) / total)) : 100;
    if (this.deps.isTTY) {
      const now = this.deps.now();
      if (done < total && now - this.lastAt < TTY_INTERVAL_MS) return;
      this.lastAt = now;
      const text = this.deps.line(percent, done, total);
      this.deps.write(`\r${text.padEnd(this.width)}`);
      this.width = Math.max(this.width, text.length);
      this.shown = true;
      return;
    }
    const step = Math.floor(percent / PLAIN_STEP_PERCENT) * PLAIN_STEP_PERCENT;
    if (step <= this.lastPercent) return;
    this.lastPercent = step;
    this.deps.write(`${this.deps.line(step, done, total)}\n`);
  }

  /** Ends the rewritten line (terminal only). */
  finish(): void {
    if (this.deps.isTTY && this.shown) this.deps.write("\n");
    this.shown = false;
  }
}
