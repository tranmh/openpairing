"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { ConfirmDialog } from "@/components/league/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CopyableCode } from "@/components/ui/copyable-code";
import type { ClubMemberValues } from "@/lib/validations/club-rating";
import { addMember, inviteMember, removeMember, saveMember } from "./rating-api";
import { useClubAction } from "./use-club-action";

export interface MemberItem {
  id: string;
  name: string;
  fideId: string | null;
  nationalId: string | null;
  active: boolean;
  hasAccount: boolean;
}

export function MembersPanel({ clubId, members }: { clubId: string; members: MemberItem[] }) {
  const t = useTranslations("clubRating");
  const { busy, run } = useClubAction();
  const [formKey, setFormKey] = useState(0);
  return (
    <div className="space-y-4">
      <ul className="divide-y text-sm" data-testid="club-members">
        {members.map((m) => (
          <MemberRow key={m.id} clubId={clubId} member={m} />
        ))}
      </ul>
      <MemberFields key={formKey} submitLabel={t("addMember")} busy={busy} onSubmit={(v) => void run(() => addMember(clubId, v), () => setFormKey((k) => k + 1))} />
    </div>
  );
}

function MemberRow({ clubId, member }: { clubId: string; member: MemberItem }) {
  const t = useTranslations("clubRating");
  const tc = useTranslations("common");
  const { busy, run } = useClubAction();
  const [open, setOpen] = useState<"edit" | "remove" | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const close = () => setOpen(null);

  if (open === "edit") {
    return (
      <li className="py-3">
        <MemberFields member={member} submitLabel={tc("save")} busy={busy} onCancel={close} onSubmit={(v) => void run(() => saveMember(clubId, member.id, v), close)} />
      </li>
    );
  }
  return (
    <li className="space-y-2 py-2" data-testid={`club-member-${member.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 basis-40 font-medium">{member.name}</span>
        <Badge variant={member.active && member.hasAccount ? "secondary" : "outline"}>
          {!member.active ? t("left") : member.hasAccount ? t("account") : t("noAccount")}
        </Badge>
        {member.active ? (
          <>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(() => inviteMember(clubId, member.id), (d) => setLink(d.url))}>
              {t("invite")}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setOpen("edit")}>
              {tc("edit")}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setOpen("remove")}>
              {t("remove")}
            </Button>
          </>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void run(() => saveMember(clubId, member.id, { name: member.name, fideId: member.fideId, nationalId: member.nationalId, active: true }))}
          >
            {t("takeBack")}
          </Button>
        )}
      </div>
      {link && (
        <div className="space-y-1 text-xs" data-testid="club-member-link">
          <p className="text-muted-foreground">{t("inviteHelp")}</p>
          <CopyableCode value={link} />
        </div>
      )}
      <ConfirmDialog
        open={open === "remove"}
        title={`${t("remove")}: ${member.name}`}
        description={t("removeHelp")}
        confirmLabel={t("remove")}
        busy={busy}
        destructive
        onConfirm={() => void run(() => removeMember(clubId, member.id), close)}
        onCancel={close}
        testId="club-member-remove"
      />
    </li>
  );
}

function MemberFields({
  member,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  member?: MemberItem;
  submitLabel: string;
  busy: boolean;
  onSubmit: (v: ClubMemberValues) => void;
  onCancel?: () => void;
}) {
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  const { register, handleSubmit } = useForm<{ name: string; fideId: string; nationalId: string }>({
    defaultValues: { name: member?.name ?? "", fideId: member?.fideId ?? "", nationalId: member?.nationalId ?? "" },
  });
  return (
    <form className="space-y-3" onSubmit={handleSubmit(onSubmit)} data-testid={member ? "club-member-edit" : "club-member-add"}>
      <div className="bg-grid-3">
        <label className="bg-field">
          <span className="bg-label">{tc("name")}</span>
          <input className="bg-input" required maxLength={200} {...register("name")} />
        </label>
        <label className="bg-field">
          <span className="bg-label">{tp("fideId")}</span>
          <input className="bg-input" maxLength={40} {...register("fideId")} />
        </label>
        <label className="bg-field">
          <span className="bg-label">{tp("nationalId")}</span>
          <input className="bg-input" maxLength={40} {...register("nationalId")} />
        </label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant={member ? "default" : "outline"} disabled={busy}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>
            {tc("cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}
