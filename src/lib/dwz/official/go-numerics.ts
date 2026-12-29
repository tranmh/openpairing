// src/lib/dwz/official/go-numerics.ts
//
// Go numeric/formatting semantics, replicated bit-faithfully for the official
// DWZ engine port (portal64godwz `internal/utils/rating.go`).
//
// Why this file exists: the Go engine's performance-rating lookup is keyed by
// `fmt.Sprintf("%.2f", probability)`. The quantisation is therefore part of the
// algorithm, not a display concern — two probabilities that format to the same
// string share a rating value, and the *tie-breaking rule* of Go's formatter
// decides which bucket a value like 1/8 = 0.125 lands in. JavaScript disagrees
// with Go on exactly those ties, so we cannot use `Number.prototype.toFixed`.
//
// Differences replicated here:
//   * `fmt.Sprintf("%.Nf", x)` — Go converts the float64 to its EXACT decimal
//     value and rounds half-to-EVEN. `toFixed` rounds half-AWAY-from-zero on
//     the exact value ("pick the larger n"). Diverges for 0.125 (Go "0.12",
//     JS "0.13"), 0.625 (Go "0.62", JS "0.63"), ...
//   * `math.Round(x)` — half away from zero. `Math.round` is half toward
//     +Infinity, so they differ for negative halves (Go -1, JS -0).
//   * `int(x)` on a float — truncation toward zero (`Math.trunc`).

/** Go `math.Round`: round half away from zero. */
export function goRound(value: number): number {
  if (Number.isNaN(value)) return NaN;
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/** Go `int(float64)` conversion: truncate toward zero. */
export function goTruncToInt(value: number): number {
  return Math.trunc(value);
}

/**
 * Go `fmt.Sprintf("%.<precision>f", value)`.
 *
 * Uses exact binary→decimal expansion via BigInt, then rounds half-to-even —
 * matching `strconv.ftoa`'s `shouldRoundUp` (ties go to the even last digit;
 * a tie with zero kept digits rounds down, which is the same as "0 is even").
 * The sign is preserved even when the result is zero, as Go does ("-0.00").
 */
export function goFormatFixed(value: number, precision: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (value === Infinity) return "+Inf";
  if (value === -Infinity) return "-Inf";

  const negative = value < 0 || Object.is(value, -0);
  const abs = Math.abs(value);

  // Decompose |value| = mantissa * 2^exponent exactly.
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, abs);
  const high = view.getUint32(0);
  const low = view.getUint32(4);
  const biasedExponent = (high >>> 20) & 0x7ff;
  const fractionBits = (BigInt(high & 0xfffff) << BigInt(32)) | BigInt(low);

  let mantissa: bigint;
  let exponent: number;
  if (biasedExponent === 0) {
    // Subnormal (includes zero).
    mantissa = fractionBits;
    exponent = -1074;
  } else {
    mantissa = fractionBits | (BigInt(1) << BigInt(52));
    exponent = biasedExponent - 1075;
  }

  const scale = BigInt(10) ** BigInt(precision);
  let numerator: bigint;
  let denominator: bigint;
  if (exponent >= 0) {
    numerator = mantissa * (BigInt(1) << BigInt(exponent)) * scale;
    denominator = BigInt(1);
  } else {
    numerator = mantissa * scale;
    denominator = BigInt(1) << BigInt(-exponent);
  }

  let quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const doubledRemainder = remainder * BigInt(2);
  if (doubledRemainder > denominator) {
    quotient += BigInt(1);
  } else if (doubledRemainder === denominator && quotient % BigInt(2) === BigInt(1)) {
    // Exact tie → round half to even.
    quotient += BigInt(1);
  }

  const digits = quotient.toString().padStart(precision + 1, "0");
  const integerPart = digits.slice(0, digits.length - precision);
  const fractionPart =
    precision > 0 ? `.${digits.slice(digits.length - precision)}` : "";

  return `${negative ? "-" : ""}${integerPart}${fractionPart}`;
}
