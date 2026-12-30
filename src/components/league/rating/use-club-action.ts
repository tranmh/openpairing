"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

/** Run a request of the club rating screens: the refusal as a toast, the page read again after a success. */
export function useClubAction() {
  const t = useTranslations("common");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run<T>(request: () => Promise<{ ok: true; data: T } | { ok: false; error?: string }>, onDone?: (data: T) => void): Promise<boolean> {
    setBusy(true);
    try {
      const r = await request();
      if (!r.ok) {
        toast.error(r.error || t("actionFailed"));
        // A refusal often means the page shows an older state.
        router.refresh();
        return false;
      }
      toast.success(t("saved"));
      onDone?.(r.data);
      router.refresh();
      return true;
    } catch {
      toast.error(t("networkError"));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}
