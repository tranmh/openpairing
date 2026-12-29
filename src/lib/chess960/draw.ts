import { randomInt } from "node:crypto";

/**
 * Draw a random Chess960 starting-position number. Uses crypto randomness
 * so the draw is auditable as fair, not Math.random.
 */
export function drawSp(): number {
  return randomInt(0, 960);
}
