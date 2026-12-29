import { ArrowUpDown } from "lucide-react";
import { resolveStartRating } from "@/lib/pairing/rating-snapshot";
import type { Player } from "./player-table-types";

// Sortable column header for TanStack columnDef.header - styled as a
// Board Grid link-style button (mono uppercase header).
export function SortHeader({
  label,
  onClick,
  title,
}: {
  label: string;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        background: "transparent",
        border: 0,
        padding: 0,
        font: "inherit",
        color: "inherit",
        textTransform: "uppercase",
        letterSpacing: ".14em",
        cursor: "pointer",
      }}
    >
      {label}
      <ArrowUpDown className="h-3 w-3" />
    </button>
  );
}

// resolveStartRating semantics ("0 = unset" falls back to live), so the
// column agrees with pairing/tiebreak/standings instead of showing a
// frozen-at-0 sentinel.
export function startNat(p: Player): number {
  return resolveStartRating(p.ratingNationalAtStart, p.ratingNational);
}

export function startInt(p: Player): number {
  return resolveStartRating(p.ratingInternationalAtStart, p.ratingInternational);
}
