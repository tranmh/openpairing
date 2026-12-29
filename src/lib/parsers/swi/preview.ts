import type { SwiPreview, SwiPreviewSample } from "./types";
import { arrayOf, attrsOf, parseSwiRoot } from "./xml";

/**
 * Preview a SWI-XML file: counts + first rows, without committing anything.
 * Ported from `previewSWI` (`import_service.go` ~line 508).
 *
 * Unlike `parseSwiXml`, a malformed document is NOT thrown — it is reported
 * in `errors` and an empty-but-valid preview is returned, exactly matching
 * Go's `previewSWI` (which appends to `preview.Errors` and returns `nil`
 * for the error instead of propagating it, unlike `importSWI`).
 */
export function previewSwiXml(xml: string): SwiPreview {
  let root: Record<string, unknown>;
  try {
    root = parseSwiRoot(xml);
  } catch (err) {
    return {
      totalRecords: 0,
      headers: [],
      sampleData: [],
      metadata: { tournamentCount: 0, playerCount: 0, pairingCount: 0 },
      errors: [err instanceof Error ? err.message : String(err)],
    };
  }

  const tourAttrs = attrsOf(root);
  const rawPlayers = arrayOf(root.player);
  const rawPairings = arrayOf(root.pairing);

  const sampleData: SwiPreviewSample[] = [
    {
      type: "tournament",
      name: tourAttrs.name ?? "",
      date: tourAttrs.date ?? "",
      location: tourAttrs.location ?? "",
    },
  ];

  if (rawPlayers.length > 0) {
    const p = attrsOf(rawPlayers[0]);
    sampleData.push({
      type: "player",
      name: p.name ?? "",
      rating: p.rating ?? "",
      country: p.country ?? "",
    });
  }

  if (rawPairings.length > 0) {
    const pr = attrsOf(rawPairings[0]);
    sampleData.push({
      type: "pairing",
      round: pr.round ?? "",
      white: pr.white ?? "",
      black: pr.black ?? "",
      result: pr.result ?? "",
    });
  }

  return {
    totalRecords: 1 + rawPlayers.length + rawPairings.length,
    headers: ["Tournament", "Players", "Pairings"],
    sampleData,
    metadata: {
      tournamentCount: 1,
      playerCount: rawPlayers.length,
      pairingCount: rawPairings.length,
    },
    errors: [],
  };
}
