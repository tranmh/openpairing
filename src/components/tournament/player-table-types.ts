import type { useTranslations } from "next-intl";
import type { SortingDisplay } from "@/generated/prisma/client";
import type { FilterableCategory } from "@/lib/category/player-filter";
import type { MoveTarget } from "./player-move-dialog";
import type { SubgroupRow } from "./subgroup-manager";

/**
 * Shared types of the players-page table (`player-table.tsx` and its
 * `player-table-*` / `use-player-actions` siblings).
 */

export interface Player {
  id: string;
  name: string;
  title: string | null;
  ratingNational: number;
  ratingInternational: number;
  ratingNationalAtStart: number | null;
  ratingInternationalAtStart: number | null;
  fideId: string | null;
  nationalId: string | null;
  birthDate: string | null;
  federation: string | null;
  sex: string | null;
  email: string | null;
  club: string | null;
  clubNumber: number | null;
  klassenstufe: string | null;
  kFactor: number | null;
  group: string | null;
  subgroupId: string | null;
  type: string | null;
  startingRank: number;
  pointsAdd: number | null;
  /** The player's fixed board (individual tournaments). */
  boardNumberPair?: number | null;
  active: boolean;
  publicRemark?: string | null;
  /** Absent for read-only viewers (stripped server-side). */
  staffRemark?: string | null;
}

export interface PlayerTableProps {
  tournamentId: string;
  tournamentType?: string;
  /** School tournament: shows the Klassenstufe column and relabels "Verein"
   *  as "Verein / Schule". */
  isSchoolTournament?: boolean;
  /** Public slug — required for the danger-zone resort dialog (slug-confirm). */
  publicSlug?: string;
  initialPlayers: Player[];
  ageGroups: string[];
  /** The age-class cutoff date in effect (ISO; the stored one or 1 Jan of the start year). */
  ageClassCutoff?: string;
  categories?: FilterableCategory[];
  sortingDisplay?: SortingDisplay;
  rrMode?: string;
  /** Round-robin seed order ("rank" | "rating" | "random"); only "rank" uses the starting list. */
  rrSortOrder?: string;
  /** Round-1 stage has StageGroups (grouped RR applies rrSortOrder for every rrMode). */
  rrGrouped?: boolean;
  /** A club seeded the field by its own rating (`isSeededByClubRating`): no rating order to compare with. */
  clubSeeded?: boolean;
  hasRounds?: boolean;
  fideRatingType?: string;
  /** Foreign ARBITER viewing someone else's tournament: hide every mutating control. */
  readOnly?: boolean;
  /** Pre-start sibling tournaments in the same event that players may be moved to. */
  moveTargets?: MoveTarget[];
  /** Whether the tournament is attached to an event — drives the disabled-move explanation. */
  hasEvent?: boolean;
  /** Swiss subgroups (individual Swiss only) — drives the subgroup column + manager. */
  initialSubgroups?: SubgroupRow[];
  /** Pairing engine — the subgroup manager warns for non-bbp engines. */
  pairingEngine?: string;
  /** FIDE-mode hard lock — the subgroup preference is skipped while ACTIVE. */
  fideModeActive?: boolean;
}

/** One entry of GET /api/rating-lists?nonEmpty=1 as the update-ratings dropdown uses it. */
export interface RatingListOption {
  id: string;
  type: string;
  validityPeriod: string | null;
  importedAt: string;
}

/** Which bulk action the confirmation dialog is open for. */
export type BulkConfirmKind = "activate" | "deactivate" | "delete";

export type Translator = ReturnType<typeof useTranslations>;

/**
 * Everything `buildPlayerColumns` reads. The component builds it INSIDE its
 * `columns` useMemo callback from the same render's variables, so the column
 * cells close over exactly the values the inline useMemo body captured before
 * the split (including handlers from the render that last rebuilt the memo).
 */
export interface PlayerColumnsContext {
  /** useTranslations("player") */
  t: Translator;
  /** useTranslations("common") */
  tc: Translator;
  /** useTranslations("arbiterHelp") */
  th: Translator;
  canMove: boolean;
  hasRounds: boolean;
  isSchoolTournament: boolean;
  rrMode: string;
  readOnly: boolean;
  tournamentType: string | undefined;
  subgroups: SubgroupRow[];
  /** The tournament's age classes (years, ascending) and their cutoff date (ISO). */
  ageClasses: number[];
  ageClassCutoff: string;
  handleSetGroup: (playerId: string, newGroup: string) => Promise<void>;
  handleAssignSubgroup: (player: Player, subgroupId: string | null) => Promise<void>;
  handleEdit: (player: Player) => void;
  handleToggleActive: (player: Player) => Promise<void>;
  handleDelete: (playerId: string) => Promise<void>;
}
