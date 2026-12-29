/** Format remaining seconds as h:mm:ss (or m:ss under an hour). */
export function formatClock(sec: number | null): string {
  if (sec === null || sec < 0) return "–:––";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}
