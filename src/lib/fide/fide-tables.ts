// src/lib/fide/fide-tables.ts
// The two conversion tables of the FIDE Rating Regulations (B.02, effective
// 1 March 2024, art. 8.1; handbook.fide.com/chapter/B022024, read 2026-12-15):
//   Table 8.1.1  fractional score p → rating difference dp (performance)
//   Table 8.1.2  rating difference D → scoring probability PD (expected score)
// "For a zero or 1.0 score dp is necessarily indeterminate but is shown
// notionally as 800." The tiebreak TPR (C.07 art. 10.2), the norm reports and
// the Elo preview all read these two tables.

/**
 * Table 8.1.2: the first rating difference of each range and the higher-rated
 * player's scoring probability (0–3 → .50, 4–10 → .51, …, 620–735 → .99,
 * > 735 → 1.0). The lower-rated player's probability is 1 − PD.
 */
const EXPECTED_SCORE_RANGES: readonly (readonly [from: number, pd: number])[] = [
  [0, 0.5], [4, 0.51], [11, 0.52], [18, 0.53], [26, 0.54], [33, 0.55], [40, 0.56],
  [47, 0.57], [54, 0.58], [62, 0.59], [69, 0.6], [77, 0.61], [84, 0.62], [92, 0.63],
  [99, 0.64], [107, 0.65], [114, 0.66], [122, 0.67], [130, 0.68], [138, 0.69],
  [146, 0.7], [154, 0.71], [163, 0.72], [171, 0.73], [180, 0.74], [189, 0.75],
  [198, 0.76], [207, 0.77], [216, 0.78], [226, 0.79], [236, 0.8], [246, 0.81],
  [257, 0.82], [268, 0.83], [279, 0.84], [291, 0.85], [303, 0.86], [316, 0.87],
  [329, 0.88], [345, 0.89], [358, 0.9], [375, 0.91], [392, 0.92], [412, 0.93],
  [433, 0.94], [457, 0.95], [485, 0.96], [518, 0.97], [560, 0.98], [620, 0.99],
  [736, 1.0],
];

/**
 * Table 8.1.1 for p = .50 … 1.00 (index = p × 100 − 50); p below .50 is the
 * mirror image (dp(p) = −dp(1 − p)), as the table itself shows.
 */
const RATING_DIFFERENCE_BY_P: readonly number[] = [
  0, 7, 14, 21, 29, 36, 43, 50, 57, 65, // .50 – .59
  72, 80, 87, 95, 102, 110, 117, 125, 133, 141, // .60 – .69
  149, 158, 166, 175, 184, 193, 202, 211, 220, 230, // .70 – .79
  240, 251, 262, 273, 284, 296, 309, 322, 336, 351, // .80 – .89
  366, 383, 401, 422, 444, 470, 501, 538, 589, 677, // .90 – .99
  800, // 1.00
];

/**
 * Expected score (Table 8.1.2) for a rating difference. Positive dp = the
 * higher-rated player's probability; negative dp = the lower-rated player's,
 * 1 − PD(|dp|).
 */
export function getExpectedScore(dp: number): number {
  const abs = Math.abs(dp);
  let pd = 0.5;
  for (const [from, value] of EXPECTED_SCORE_RANGES) {
    if (abs >= from) pd = value;
    else break;
  }
  return dp >= 0 ? pd : +(1 - pd).toFixed(2);
}

/**
 * Rating difference (Table 8.1.1) for a fractional score 0.0 – 1.0. The table
 * lists p in steps of .01, so p is rounded to two decimals first (2/3 → .67);
 * 1.0 → +800 and 0 → −800, the table's notional values.
 */
export function getRatingDifference(score: number): number {
  if (!Number.isFinite(score)) return 0;
  // Round to the table's .01 steps; the epsilon keeps 0.675 (binary 0.67499…) at .68.
  const hundredths = Math.round(Math.min(1, Math.max(0, score)) * 100 + 1e-9);
  if (hundredths >= 50) return RATING_DIFFERENCE_BY_P[hundredths - 50];
  return -RATING_DIFFERENCE_BY_P[100 - hundredths - 50];
}
