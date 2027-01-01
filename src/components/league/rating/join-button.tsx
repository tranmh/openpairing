"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { joinClub } from "./rating-api";
import { useClubAction } from "./use-club-action";

export function JoinClubButton({ token }: { token: string }) {
  const t = useTranslations("clubRating");
  const router = useRouter();
  const { busy, run } = useClubAction();
  return (
    <Button type="button" disabled={busy} data-testid="club-join" onClick={() => void run(() => joinClub(token), (d) => router.push(`/league/my/clubs/${d.clubId}/tournaments`))}>
      {t("join")}
    </Button>
  );
}
