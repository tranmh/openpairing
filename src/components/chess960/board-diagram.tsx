import { spToFen } from "@/lib/chess960";
import { FenDiagram } from "./fen-diagram";

/**
 * Static SVG diagram of a Chess960 starting position — thin wrapper over
 * FenDiagram (SP → starting FEN). Pure presentational Server Component.
 */
export function BoardDiagram({
  sp,
  size = 192,
  className,
}: {
  sp: number;
  size?: number;
  className?: string;
}) {
  return (
    <FenDiagram
      fen={spToFen(sp)}
      size={size}
      className={className}
      ariaLabel={`Chess960 ${sp}`}
    />
  );
}
