/**
 * The OpenPairing logo mark: two pawns joined by the pairing link.
 * The artwork and its colours are those of `public/icons/logo.svg` /
 * `logo.md` (rasters: `scripts/build-logo-assets.mjs`).
 *
 * `tile` puts the mark on the logo's cream background, as a rounded tile:
 * needed on a dark surface, where the dark pawn would not show.
 */
const GREEN = "#2E5E3A";
const DARK = "#1A1A1A";
const CREAM = "#E9E3D6";

interface BrandMarkProps {
  tile?: boolean;
  className?: string;
}

export function BrandMark({ tile = false, className }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 200 200"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {tile && <rect width="200" height="200" rx="40" fill={CREAM} />}
      {/* The artwork spans y 15..149: moved down to the box's centre, and
          drawn smaller on a tile so it keeps a margin. */}
      <g transform={tile ? "translate(14 29.48) scale(0.86)" : "translate(0 18)"}>
        <circle cx="55" cy="39" r="24" fill={GREEN} />
        <circle cx="145" cy="39" r="24" fill={DARK} />
        <path
          d="M37 62C25 79 15 105 13 139Q12 149 22 149H178Q188 149 187 139C185 105 175 79 163 62L145 77L127 62H73L55 77Z"
          fill={DARK}
        />
        <path
          d="M37 62C25 79 15 105 13 139Q12 149 22 149H100V119H91V100H73L55 77Z"
          fill={GREEN}
        />
        <rect x="53" y="91" width="94" height="38" rx="19" fill={CREAM} />
        <rect x="61" y="99" width="78" height="22" rx="11" fill={GREEN} />
      </g>
    </svg>
  );
}

interface BrandWordmarkProps {
  /**
   * The surface follows the light / dark theme (shadcn tokens): in the dark
   * theme both halves take the surrounding text colour, as the logo's colours
   * do not show on a dark background.
   */
  themed?: boolean;
}

/**
 * The name in the logo's two colours ("Open" green, "Pairing" dark), for a
 * light surface. On the dark header the name stays plain text.
 */
export function BrandWordmark({ themed = false }: BrandWordmarkProps) {
  // Whole literals: Tailwind finds class names by reading the source.
  return (
    <span translate="no">
      <span className={themed ? "text-[#2E5E3A] dark:text-inherit" : "text-[#2E5E3A]"}>
        Open
      </span>
      <span className={themed ? "text-[#1A1A1A] dark:text-inherit" : "text-[#1A1A1A]"}>
        Pairing
      </span>
    </span>
  );
}
