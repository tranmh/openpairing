"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";

type Kind =
  | "dwz-sync"
  | "fide-sync-standard"
  | "fide-sync-rapid"
  | "fide-sync-blitz"
  | "db-backup"
  | "backup-purge";

type FideListType = "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ";

const FIDE_KIND_TO_TYPE: Record<string, FideListType> = {
  "fide-sync-standard": "FIDE_STANDARD",
  "fide-sync-rapid": "FIDE_RAPID",
  "fide-sync-blitz": "FIDE_BLITZ",
};

export function TriggerButtons({ showBackupPurge }: { showBackupPurge: boolean }) {
  const t = useTranslations("admin");
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [busy, setBusy] = useState<Kind | null>(null);

  const trigger = (kind: Kind) => {
    setBusy(kind);
    startTransition(async () => {
      try {
        const fideType = FIDE_KIND_TO_TYPE[kind];
        const res = fideType
          ? await apiFetch("/api/admin/jobs/fide-sync", {
              method: "POST",
              body: { type: fideType },
              parse: "none",
              errorBody: "lenient",
            })
          : await apiFetch(`/api/admin/jobs/${kind}`, { method: "POST", parse: "none", errorBody: "lenient" });
        if (!res.ok) {
          throw new Error(res.error ?? `HTTP ${res.status}`);
        }
        toast.success(t("starting"));
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(null);
      }
    });
  };

  return (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
      <button
        type="button"
        className="bg-btn"
        onClick={() => trigger("dwz-sync")}
        disabled={isPending && busy === "dwz-sync"}
      >
        {t("triggerDwzSync")}
      </button>
      <button
        type="button"
        className="bg-btn"
        onClick={() => trigger("fide-sync-standard")}
        disabled={isPending && busy === "fide-sync-standard"}
      >
        {t("triggerFideStandardSync")}
      </button>
      <button
        type="button"
        className="bg-btn ghost"
        onClick={() => trigger("fide-sync-rapid")}
        disabled={isPending && busy === "fide-sync-rapid"}
      >
        {t("triggerFideRapidSync")}
      </button>
      <button
        type="button"
        className="bg-btn ghost"
        onClick={() => trigger("fide-sync-blitz")}
        disabled={isPending && busy === "fide-sync-blitz"}
      >
        {t("triggerFideBlitzSync")}
      </button>
      <button
        type="button"
        className="bg-btn"
        onClick={() => trigger("db-backup")}
        disabled={isPending && busy === "db-backup"}
      >
        {t("triggerDbBackup")}
      </button>
      {showBackupPurge ? (
        // /api/admin/jobs/backup-purge is requireSuperAdmin() — destructive.
        <button
          type="button"
          className="bg-btn ghost"
          onClick={() => trigger("backup-purge")}
          disabled={isPending && busy === "backup-purge"}
        >
          {t("triggerBackupPurge")}
        </button>
      ) : null}
    </div>
  );
}
