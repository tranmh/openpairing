"use client";

import { useState, useEffect, useCallback } from "react";
import { FideImport } from "./fide-import";
import { NationalImport } from "./national-import";
import { RatingListTable } from "./rating-list-table";
import { useTranslations } from "next-intl";
import { isAdminTier } from "@/lib/roles";
import { apiFetch } from "@/lib/client/api-fetch";

interface RatingListItem {
  id: string;
  type: string;
  validityPeriod: string | null;
  importedAt: string;
  playerCount: number;
}

interface RatingListTabsProps {
  userRole: string;
}

export function RatingListTabs({ userRole }: RatingListTabsProps) {
  const t = useTranslations("ratingList");
  const [lists, setLists] = useState<RatingListItem[]>([]);
  const [activeTab, setActiveTab] = useState<"fide" | "national">("fide");

  // Only administrators import; everyone reads the table below.
  const canManage = isAdminTier(userRole);

  const refresh = useCallback(async () => {
    const res = await apiFetch<RatingListItem[]>("/api/rating-lists", { errorBody: "skip" });
    if (res.ok) {
      setLists(res.data);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount; refresh() is also passed as a callback to children for re-fetching
    refresh();
  }, [refresh]);

  return (
    <div>
      {canManage && (
        <>
          <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
            <button
              type="button"
              className={`bg-chip ${activeTab === "fide" ? "on" : ""}`}
              onClick={() => setActiveTab("fide")}
            >
              {t("fide")}
            </button>
            <button
              type="button"
              className={`bg-chip ${activeTab === "national" ? "on" : ""}`}
              onClick={() => setActiveTab("national")}
            >
              {t("national")}
            </button>
          </div>
          <div style={{ marginBottom: 18 }}>
            {activeTab === "fide" ? (
              <FideImport onImported={refresh} />
            ) : (
              <NationalImport onImported={refresh} />
            )}
          </div>
        </>
      )}

      <RatingListTable lists={lists} onRefresh={refresh} userRole={userRole} />
    </div>
  );
}
