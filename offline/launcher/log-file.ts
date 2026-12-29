/**
 * A log file rotated by size (docs/plans/offline-single-binary.md, Phase 2):
 * `<name>.log` grows to `maxBytes`, then becomes `<name>.1.log` (the older
 * ones move up, the oldest beyond `keep` is deleted). Synchronous writes:
 * a crash loses nothing that was written.
 */
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, renameSync, rmSync, writeSync } from "node:fs";
import path from "node:path";

export const LOG_MAX_BYTES = 5 * 1024 * 1024;
export const LOG_KEEP = 5;

export class RotatingLog {
  private fd: number | null = null;
  private size = 0;

  constructor(
    private readonly dir: string,
    private readonly name: string,
    private readonly maxBytes = LOG_MAX_BYTES,
    private readonly keep = LOG_KEEP,
  ) {}

  /** `<dir>/<name>.log`, or `<name>.<n>.log` for the n-th older one. */
  file(n = 0): string {
    return path.join(this.dir, n === 0 ? `${this.name}.log` : `${this.name}.${n}.log`);
  }

  private open(): number {
    if (this.fd === null) {
      mkdirSync(this.dir, { recursive: true });
      this.fd = openSync(this.file(), "a", 0o600);
      this.size = fstatSync(this.fd).size;
    }
    return this.fd;
  }

  private rotate(): void {
    if (this.fd !== null) closeSync(this.fd);
    this.fd = null;
    rmSync(this.file(this.keep), { force: true });
    for (let n = this.keep - 1; n >= 0; n -= 1) {
      if (existsSync(this.file(n))) renameSync(this.file(n), this.file(n + 1));
    }
  }

  write(text: string | Buffer): void {
    const data = typeof text === "string" ? Buffer.from(text, "utf8") : text;
    try {
      if (this.size > 0 && this.size + data.length > this.maxBytes) this.rotate();
      const fd = this.open();
      writeSync(fd, data);
      this.size += data.length;
    } catch {
      // A log that cannot be written must not stop the tournament.
    }
  }

  /** One line with a timestamp. */
  line(text: string): void {
    this.write(`${new Date().toISOString()} ${text}\n`);
  }

  close(): void {
    if (this.fd !== null) closeSync(this.fd);
    this.fd = null;
  }
}
