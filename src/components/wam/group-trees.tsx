import { getTranslations } from "next-intl/server";
import { BracketTree } from "@/components/knockout/bracket-tree";
import { FinalPlaces } from "@/components/knockout/final-places";
import { PageRefresher } from "@/components/public/page-refresher";
import { anonymousBracket } from "@/lib/knockout/match-view";
import { loadGroupTrees } from "@/lib/wam/load-group-trees";

/**
 * The trees of a WAM whose groups play a knockout each, one below the other,
 * to look at only and kept current by themselves; the places under a finished
 * one. `group`: that group alone. Before the first round the pairings it will have.
 */
export async function GroupTrees({ tournamentId, group }: { tournamentId: string; group: string | null }) {
  const [{ trees, provisional }, tp, tf, t] = await Promise.all([loadGroupTrees(tournamentId), getTranslations("player"), getTranslations("followUp"), getTranslations("pairing")]);
  const shown = trees.filter((tree) => group === null || tree.label === group);
  if (shown.length === 0) return <p style={{ color: "var(--bg-muted)" }}>{t("noPairings")}</p>;
  return (
    <div className={provisional ? "stage-provisional" : undefined} style={{ display: "grid", gap: 24, marginBottom: 24 }} data-testid="group-trees">
      <PageRefresher />
      {shown.map((tree) => (
        <section key={tree.label} data-testid="group-tree" style={{ minWidth: 0 }}>
          <h3 className="bg-h3" style={{ marginBottom: 10 }}>
            {tp("group")} {tree.label} {provisional && <span className="bg-tag">{tf("provisional")}</span>}
          </h3>
          <BracketTree bracket={anonymousBracket(tree.bracket, true)} tournamentId={tournamentId} players />
          {tree.places && (
            <div style={{ marginTop: 16 }}>
              <FinalPlaces places={tree.places} players />
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
