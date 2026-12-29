"use client";

import { useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";
import { Button } from "@/components/ui/button";

export function EndImpersonationButton() {
  const t = useTranslations("impersonation");
  const [pending, start] = useTransition();

  const end = () => {
    start(async () => {
      const res = await apiFetch("/api/auth/end-impersonation", { method: "POST", parse: "none", errorBody: "lenient" });
      if (!res.ok) {
        toast.error(res.error ?? `HTTP ${res.status}`);
        return;
      }
      window.location.href = "/admin/users";
    });
  };

  return (
    <Button
      size="sm"
      variant="outline"
      className="border-amber-900 bg-white/80 text-amber-950 hover:bg-white"
      onClick={end}
      disabled={pending}
    >
      {t("endButton")}
    </Button>
  );
}
