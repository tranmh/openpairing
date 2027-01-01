"use client";

import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";

interface RatingListItem {
  id: string;
  type: string;
  validityPeriod: string | null;
  importedAt: string;
  playerCount: number;
}

interface RatingListTableProps {
  lists: RatingListItem[];
  onRefresh: () => void;
  userRole: string;
}

/** fide-sync answers `{ skipped }` / `{ playerCount }` on success, `{ error }` on failure. */
type FideSyncBody = { error?: string; skipped?: boolean; playerCount?: number };

const FIDE_TYPES = new Set(["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"]);

function tagVariant(type: string): string {
  if (FIDE_TYPES.has(type)) return "ok";
  return "muted";
}

export function RatingListTable({
  lists,
  onRefresh,
  userRole,
}: RatingListTableProps) {
  const t = useTranslations("ratingList");
  const tc = useTranslations("common");
  const format = useFormat();
  const [deleting, setDeleting] = useState<string | null>(null);
  const [resyncing, setResyncing] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const isAdmin = userRole === "ADMIN" || userRole === "SUPER_ADMIN";

  async function handleDelete(id: string) {
    setDeleting(id);
    setDeleteError(null);
    try {
      const res = await apiFetch(`/api/rating-lists/${id}`, {
        method: "DELETE",
        parse: "none",
        errorBody: "strict",
      });
      if (res.ok) {
        onRefresh();
      } else {
        setDeleteError(res.error || t("failedDelete"));
      }
    } catch {
      setDeleteError(tc("networkError"));
    } finally {
      setDeleting(null);
    }
  }

  async function handleResync(type: string) {
    setResyncing(type);
    try {
      // The body is read leniently on both outcomes, before the ok check.
      const res = await apiFetch<FideSyncBody, FideSyncBody>("/api/rating-lists/fide-sync", {
        method: "POST",
        body: { type, force: true },
        parse: "lenient",
        errorBody: "lenient",
      });
      const json = res.ok ? res.data : res.body;
      if (!res.ok) {
        toast.error(json.error || t("fideSyncFailed"));
        return;
      }
      if (json?.skipped) {
        toast.info(t("fideSyncSkipped"));
      } else {
        toast.success(t("fideSyncDone", { count: json.playerCount ?? 0 }));
      }
      onRefresh();
    } catch {
      toast.error(t("fideSyncFailed"));
    } finally {
      setResyncing(null);
    }
  }

  if (lists.length === 0) {
    return (
      <div className="bg-form-card" style={{ textAlign: "center" }}>
        <p style={{ color: "var(--bg-muted)", margin: "8px 0" }}>
          {t("noLists")}
        </p>
      </div>
    );
  }

  return (
    <div>
      {deleteError && (
        <p
          style={{ color: "var(--bg-err)", fontSize: "0.8125rem", marginBottom: 10 }}
        >
          {deleteError}
        </p>
      )}

      <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
        <table className="bg-table">
          <thead>
            <tr>
              <th>{tc("type")}</th>
              <th>{t("period")}</th>
              <th className="right">{tc("players")}</th>
              <th>{t("imported")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lists.map((list) => (
              <tr key={list.id}>
                <td>
                  <span className={`bg-tag ${tagVariant(list.type)}`}>
                    {t(`typeLabels.${list.type}`)}
                  </span>
                </td>
                <td className="num">{list.validityPeriod ?? "-"}</td>
                <td className="num right">
                  {format.number(list.playerCount)}
                </td>
                <td className="num" style={{ color: "var(--bg-muted)" }}>
                  {format.dateTime(list.importedAt)}
                </td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  {isAdmin && FIDE_TYPES.has(list.type) && (
                    <button
                      type="button"
                      className="bg-btn ghost sm"
                      disabled={resyncing !== null}
                      onClick={() => handleResync(list.type)}
                      title={t("fideResyncNow")}
                      aria-label={t("fideResyncNow")}
                    >
                      {resyncing === list.type ? "…" : `↻ ${tc("resync")}`}
                    </button>
                  )}
                  {isAdmin && (
                    <AlertDialog>
                      <AlertDialogTrigger
                        className="bg-btn ghost sm"
                        style={{ marginLeft: 6, color: "var(--bg-err)" }}
                      >
                        {tc("delete")}
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>{t("deleteList")}</AlertDialogTitle>
                          <AlertDialogDescription>
                            {t("deleteListConfirm")}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
                          <AlertDialogAction
                            disabled={deleting === list.id}
                            onClick={() => handleDelete(list.id)}
                          >
                            {deleting === list.id ? t("deleting") : tc("delete")}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
