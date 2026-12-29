"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import { sendTournamentForm, submitFailure } from "./tournament-submit-request";

interface UseTournamentSubmitArgs {
  mode: "create" | "edit";
  initialData?: TournamentFormValues & { id?: string };
  readOnly: boolean;
  router: ReturnType<typeof useRouter>;
}

/**
 * Save handler of TournamentForm: the loading flag, the FIDE-mode
 * break-glass state, the explained block of a refused save (shown in the
 * BlockedActionDialog) and the toasts. The request itself lives in
 * `sendTournamentForm` (tournament-submit-request.ts).
 */
export function useTournamentSubmit({ mode, initialData, readOnly, router }: UseTournamentSubmitArgs) {
  const [loading, setLoading] = useState(false);
  // FIDE-mode break-glass: holds the payload of a save that was answered
  // with 409 + FIDE_MODE_LOCKED until the arbiter confirms or cancels.
  const [breakGlassData, setBreakGlassData] = useState<TournamentFormValues | null>(null);
  // An explained block (a lock of the settings PUT, final review): what is
  // blocked, why, and the ways out — instead of a toast with the bare message.
  const [block, setBlock] = useState<BlockPayload | null>(null);
  const t = useTranslations("tournament");

  // NOTE: react-hook-form passes the DOM event as the second argument, so the
  // break-glass flag must be an explicit `true`, never a truthiness check.
  async function onSubmit(data: TournamentFormValues, breakGlass?: unknown) {
    if (readOnly) return;
    setLoading(true);
    try {
      const response = await sendTournamentForm({
        mode,
        tournamentId: initialData?.id,
        data,
        breakGlass: breakGlass === true,
      });

      if (!response.ok) {
        // Surface the API's message — a swallowed 400 here used to make the
        // whole save look like it "just didn't stick" (e.g. a rejected type
        // change or a failed refine dropped ALL edits without a word). The
        // error body is read leniently (a non-JSON body arrives as {}).
        const failure = submitFailure(response.status, response.body, `${t("saveFailed")} (${response.status})`);
        setLoading(false);
        if (failure.kind === "breakGlass") {
          // FIDE-mode hard lock: offer the explicit break-glass confirmation
          // instead of a dead-end error toast. Confirming re-sends this exact
          // payload with breakGlass: true (irreversible revoke server-side).
          setBreakGlassData(data);
        } else if (failure.kind === "block") {
          setBlock(failure.block);
        } else {
          toast.error(failure.message);
        }
        return;
      }

      const result = response.data;
      router.push(`/tournaments/${result.id}`);
      router.refresh();
    } catch {
      toast.error(t("saveFailed"));
      setLoading(false);
    }
  }

  return { loading, breakGlassData, setBreakGlassData, block, dismissBlock: () => setBlock(null), onSubmit };
}
