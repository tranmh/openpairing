/**
 * Pure decisions of the "Update from SWT" dialog (swt-overwrite-dialog.tsx)
 * and of the create dialog's refusal display: reading the explained answers
 * of the two SWT routes (src/lib/api/swt.ts), the acknowledgements a preview
 * asks for, and what the change report shows first. No DOM, no requests.
 */
import type { BlockPayload, WorkaroundPayload } from "@/lib/blocks/response";
import type { KeptPlayer, MatchKey, OverwriteReport } from "@/lib/ingest/overwrite-plan";

/** A refused file or mapping, as the dialog shows it. */
export interface SwtRefusal {
  /** The headline: the route's `error` (or the block reason). */
  error: string;
  /** What was found (`reason` of a 400, the block reason of a 409). */
  reason: string | null;
  where: string | null;
  /** The rows concerned (mapping refusals). */
  rows: string[];
  expected: string | null;
  whatToDo: string | null;
  /** Further refusals of the same upload (mapping refusals: every one). */
  more: { detail: string; rows: string[] }[];
  workarounds: WorkaroundPayload[];
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

/**
 * The explained refusal of an error body: a 400 of an unreadable file
 * (`reason`, `where`, `expected`, `whatToDo`) or the class-ii 409 of a
 * mapping (`block` + `rows`, `expected`, `whatToDo`, `refusals`). Null for
 * any other body (the caller shows `error` alone).
 */
export function refusalOf(body: unknown, fallbackError: string): SwtRefusal | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const block = b.block && typeof b.block === "object" ? (b.block as BlockPayload) : null;
  if (block && block.overridable) return null;
  const reason = block ? str(block.reason) : str(b.reason);
  if (!reason && !str(b.expected)) return null;
  const refusals = Array.isArray(b.refusals) ? (b.refusals as Record<string, unknown>[]) : [];
  return {
    error: str(b.error) ?? fallbackError,
    reason,
    where: str(b.where),
    rows: strings(b.rows),
    expected: str(b.expected),
    whatToDo: str(b.whatToDo),
    more: refusals.slice(1).map((r) => ({ detail: str(r.detail) ?? "", rows: strings(r.rows) })),
    workarounds: block?.workarounds ?? [],
  };
}

/** The acknowledgements of every confirmation the preview listed (the arbiter read them all before pressing "Update"). */
export function acksOf(confirmations: readonly BlockPayload[]): string[] {
  const out: string[] = [];
  for (const c of confirmations) if (c.overridable && c.ack && !out.includes(c.ack)) out.push(c.ack);
  return out;
}

export type ReportLine =
  | { key: "kept"; count: number; changed: number }
  | { key: "added" | "removed" | "withdrawn" | "reinstated" | "roundsAdded" | "roundsRemoved" | "roundsChanged"; count: number };

/** The count lines of the report, zeros left out except "kept"; "removed" first among the changes (the one that loses data). */
export function reportLines(report: OverwriteReport): ReportLine[] {
  const c = report.counts;
  const lines: ReportLine[] = [{ key: "kept", count: c.kept, changed: c.keptChanged }];
  const rest: ReportLine[] = [
    { key: "removed", count: c.removed },
    { key: "added", count: c.added },
    { key: "withdrawn", count: c.withdrawn },
    { key: "reinstated", count: c.reinstated },
    { key: "roundsAdded", count: c.roundsAdded },
    { key: "roundsRemoved", count: c.roundsRemoved },
    { key: "roundsChanged", count: c.roundsChanged },
  ];
  return [...lines, ...rest.filter((l) => l.count > 0)];
}

/**
 * The match keys of players recognised without an id or birth date by
 * further evidence (a name several rows share, a renamed entry with the same
 * games): the report lists them with
 * their sentence, `swtOverwrite.matchedBy.<key>`.
 */
export const EVIDENCE_MATCH_KEYS = ["nameFields", "nameGames", "nameOrder", "games"] as const satisfies readonly MatchKey[];
type EvidenceMatchKey = (typeof EVIDENCE_MATCH_KEYS)[number];

/** The kept players recognised by evidence (`EVIDENCE_MATCH_KEYS`), in file order. */
export function evidenceMatches(report: OverwriteReport): (KeptPlayer & { matchedBy: EvidenceMatchKey })[] {
  return report.players.kept.filter((k): k is KeptPlayer & { matchedBy: EvidenceMatchKey } =>
    (EVIDENCE_MATCH_KEYS as readonly MatchKey[]).includes(k.matchedBy),
  );
}

/** "HH:MM" of an ISO time in the browser's zone, or null. */
export function lastUpdatedLabel(iso: string | null | undefined, locale: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
}
