import type { PairingEngine } from "./types";
import { BbpPairingsEngine } from "./bbp-engine";
import { JaVaFoEngine } from "./javafo-engine";

export function getPairingEngine(type?: "BBP_PAIRINGS" | "JAVAFO"): PairingEngine {
  switch (type) {
    case "JAVAFO":
      return new JaVaFoEngine();
    default:
      return new BbpPairingsEngine();
  }
}
