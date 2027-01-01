"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Camera } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

/**
 * Portal control letting a registered player contribute gallery photos. Photos
 * land as PENDING and are hidden from the public gallery until an arbiter
 * approves them (see the Media tab moderation queue).
 */
export function PortalPhotoUpload({ slugOrId }: { slugOrId: string }) {
  const t = useTranslations("tournamentImages");
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await apiFetch(`/api/public/tournaments/${slugOrId}/images`, {
        method: "POST",
        rawBody: form,
        parse: "none",
        errorBody: "lenient",
      });
      if (!res.ok) {
        toast.error(res.error ?? t("uploadFailed"));
        return;
      }
      toast.success(t("photoSubmitted"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={{ marginTop: 24 }}>
      <h2 style={{ fontSize: "1rem", margin: "0 0 6px", display: "flex", alignItems: "center", gap: 8 }}>
        <Camera className="h-4 w-4" />
        {t("addPhotos")}
      </h2>
      <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem", margin: "0 0 10px" }}>
        {t("portalUploadHelp")}
      </p>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) upload(file);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        className="bg-btn ghost sm"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        {busy ? t("uploading") : t("choosePhoto")}
      </button>
    </section>
  );
}
