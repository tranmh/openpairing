"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { askToJoin, withdrawJoinRequest } from "@/components/league/rating/rating-api";
import { useClubAction } from "@/components/league/rating/use-club-action";
import { Button } from "@/components/ui/button";
import type { JoinState } from "@/lib/clubs/join-requests";

/** A signed-in visitor's request to join the club (the public page of a group). */
export function JoinClub({ clubId, join }: { clubId: string; join: JoinState }) {
  const t = useTranslations("clubJoin");
  const tc = useTranslations("common");
  const format = useFormat();
  const { busy, run } = useClubAction();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");

  if (join.state === "member") return <p data-testid="club-join-member">{t("member")}</p>;
  if (join.state === "pending") {
    return (
      <div className="bg-form-card space-y-2" data-testid="club-join-sent">
        <p className="font-semibold">{t("sent")}</p>
        <p className="text-sm text-muted-foreground">{t("sentAt", { date: format.date(join.requestedAt) })}</p>
        <Button type="button" variant="outline" disabled={busy} onClick={() => void run(() => withdrawJoinRequest(clubId))}>
          {t("withdraw")}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {join.state === "declined" && <p className="text-sm text-muted-foreground">{t("declined")}</p>}
      {open ? (
        <form
          className="bg-form-card space-y-3"
          data-testid="club-join-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => askToJoin(clubId, message), () => setOpen(false));
          }}
        >
          <label className="bg-field">
            <span className="bg-label">{t("message")}</span>
            <textarea className="bg-input" rows={3} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {t("request")}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              {tc("cancel")}
            </Button>
          </div>
        </form>
      ) : (
        <Button type="button" onClick={() => setOpen(true)}>
          {t("request")}
        </Button>
      )}
    </div>
  );
}
