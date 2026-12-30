/** Points as chess players write them: 3, ½, 2½ (`""` for none yet). */
export function halves(points: number | null): string {
  if (points === null) return "";
  const whole = Math.floor(points);
  if (points === whole) return String(whole);
  return `${whole === 0 ? "" : whole}½`;
}
