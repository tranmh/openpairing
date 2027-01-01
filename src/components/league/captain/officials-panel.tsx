"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { z } from "zod";
import { teamOfficialInviteSchema } from "@/lib/validations/league-officials";

/** The invite form: the address as the routes check it; the role from the select (the route validates it). */
const inviteFormSchema = z.object({ email: teamOfficialInviteSchema.shape.email, role: z.string().min(1) });
import { inviteOfficial, loadOfficials, officialsBase, removeOfficial, revokeInvite, type OfficialsJson } from "./captain-api";

type Target = { kind: "team"; teamId: string; teamName?: string } | { kind: "club"; clubId: string };

/**
 * The officials of a team (captain, deputy, mail recipients) or the admins of
 * a club, with their open invitations (docs/plans/team-leagues.md, Phase 5).
 * The division's director and the club's admins invite by e-mail (the team's
 * registration e-mail is offered as the default), remove and revoke; a team
 * official sees the names only. Used on the director's teams page and the
 * club admin's page.
 */
export function OfficialsPanel({ target }: { target: Target }) {
  const t = useTranslations("captain");
  const format = useFormat();
  const base = officialsBase(target);
  const [json, setJson] = useState<OfficialsJson | null>(null);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    void loadOfficials(base).then((r) => {
      if (!live) return;
      if (r.ok) setJson(r.data);
      else toast.error(r.error || t("loadFailed"));
    });
    return () => {
      live = false;
    };
  }, [base, nonce, t]);

  if (!json) return <p className="text-sm text-muted-foreground">{t("loading")}</p>;
  const canManage = target.kind === "club" || json.canManage === true;

  async function remove(id: string) {
    const r = await removeOfficial(base, id);
    if (!r.ok) toast.error(r.error || t("saveFailed"));
    else toast.success(t("officialRemoved"));
    reload();
  }
  async function revoke(id: string) {
    const r = await revokeInvite(base, id);
    if (!r.ok) toast.error(r.error || t("saveFailed"));
    else toast.success(t("inviteRevoked"));
    reload();
  }

  return (
    <div className="space-y-3 text-sm" data-testid={`officials-${target.kind}`}>
      {json.officials.length === 0 ? (
        <p className="text-muted-foreground" data-testid="officials-empty">
          {t("noOfficials")}
        </p>
      ) : (
        <ul className="space-y-1" data-testid="officials-list">
          {json.officials.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{o.name}</span>
              <span className="rounded border px-1.5 text-xs">{t(`role.${o.role}`)}</span>
              {o.email && <span className="text-muted-foreground">{o.email}</span>}
              {canManage && (
                <Button type="button" size="sm" variant="ghost" onClick={() => void remove(o.id)} data-testid="official-remove">
                  {t("remove")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {json.invites.length > 0 && (
        <ul className="space-y-1" data-testid="invites-list">
          {json.invites.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2 text-muted-foreground">
              {t("invitePending", { email: i.email, role: i.role ? t(`role.${i.role}`) : "", until: format.date(i.expiresAt) })}
              {canManage && (
                <Button type="button" size="sm" variant="ghost" onClick={() => void revoke(i.id)} data-testid="invite-revoke">
                  {t("revoke")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && <InviteForm target={target} base={base} suggestedEmail={json.suggestedEmail ?? ""} onInvited={reload} />}
    </div>
  );
}

function InviteForm({ target, base, suggestedEmail, onInvited }: { target: Target; base: string; suggestedEmail: string; onInvited: () => void }) {
  const t = useTranslations("captain");
  const ids = useId();
  const roles = target.kind === "team" ? (["CAPTAIN", "DEPUTY", "MAIL_RECIPIENT"] as const) : (["CLUB_ADMIN"] as const);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<{ email: string; role: string }>({
    resolver: zodResolver(inviteFormSchema),
    defaultValues: { email: suggestedEmail, role: roles[0] },
  });

  async function onSubmit(v: { email: string; role: string }) {
    const r = await inviteOfficial(base, v);
    if (!r.ok) {
      toast.error(r.error || t("saveFailed"));
      return;
    }
    toast.success(t("invited", { email: v.email }));
    reset({ email: "", role: roles[0] });
    onInvited();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-wrap items-end gap-2" data-testid="invite-form">
      <div className="min-w-56 flex-1">
        <label htmlFor={`${ids}-email`} className="block text-xs">
          {t("inviteEmail")}
        </label>
        <input id={`${ids}-email`} type="email" className="h-8 w-full rounded border bg-background px-2" {...register("email")} data-testid="invite-email" />
        {errors.email && <p className="text-xs text-red-700">{t("invalidEmail")}</p>}
      </div>
      {roles.length > 1 && (
        <div>
          <label htmlFor={`${ids}-role`} className="block text-xs">
            {t("inviteRole")}
          </label>
          <select id={`${ids}-role`} className="h-8 rounded border bg-background px-2" {...register("role")} data-testid="invite-role">
            {roles.map((r) => (
              <option key={r} value={r}>
                {t(`role.${r}`)}
              </option>
            ))}
          </select>
        </div>
      )}
      <Button type="submit" size="sm" disabled={isSubmitting} data-testid="invite-send">
        {t("invite")}
      </Button>
      <p className="w-full text-xs text-muted-foreground">{t("inviteHelp")}</p>
    </form>
  );
}
