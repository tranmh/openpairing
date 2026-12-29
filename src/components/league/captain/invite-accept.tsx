"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { signIn } from "next-auth/react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { inviteAccountSchema } from "@/lib/validations/league-officials";
import { acceptInvite } from "./captain-api";

/**
 * Accept an invitation (docs/plans/team-leagues.md, Phase 5). The invitation
 * is bound to the invited address (review M7); this component only ever gets
 * it masked (`maskedEmail`, masked on the server). Signed in with that
 * address: one button. Signed in with another (`otherAccount`): the refusal
 * in words — the invited address masked, the account in use — and no button.
 * Not signed in and no account of the address: name, the address (typed by
 * the person, checked by the server) and a password create a player
 * account, then it signs in. An account of the address exists: sign in first
 * (the page links to the login with a way back).
 */
export function InviteAccept({
  token,
  maskedEmail,
  accountEmail,
  mode,
  loginHref,
}: {
  token: string;
  /** The invited address, masked on the server ("ca***@example.org"). */
  maskedEmail: string;
  /** `otherAccount`: the signed-in account's own address. */
  accountEmail?: string;
  mode: "signedIn" | "otherAccount" | "createAccount" | "signInFirst";
  loginHref: string;
}) {
  const t = useTranslations("captain");
  const router = useRouter();
  const ids = useId();
  const [busy, setBusy] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ name: string; email: string; password: string }>({
    resolver: zodResolver(inviteAccountSchema),
    defaultValues: { name: "", email: "", password: "" },
  });

  async function acceptSignedIn() {
    setBusy(true);
    const r = await acceptInvite({ token });
    setBusy(false);
    if (!r.ok) {
      toast.error(r.error || t("saveFailed"));
      return;
    }
    toast.success(t("inviteAccepted"));
    router.push("/league/my");
    router.refresh();
  }

  async function createAndAccept(v: { name: string; email: string; password: string }) {
    const r = await acceptInvite({ token, account: v });
    if (!r.ok) {
      toast.error(r.error || t("saveFailed"));
      return;
    }
    toast.success(t("inviteAccepted"));
    const signed = await signIn("credentials", { email: v.email, password: v.password, redirect: false });
    router.push(signed?.ok ? "/league/my" : "/login");
    router.refresh();
  }

  if (mode === "signInFirst") {
    return (
      <p className="text-sm" data-testid="invite-sign-in-first">
        {t("inviteSignInFirst")}{" "}
        <a className="underline" href={loginHref}>
          {t("signIn")}
        </a>
      </p>
    );
  }
  if (mode === "otherAccount") {
    return (
      <div className="space-y-2 text-sm" data-testid="invite-other-account" role="alert">
        <p>{t("inviteOtherAccount", { invited: maskedEmail, account: accountEmail ?? "" })}</p>
        <p className="text-muted-foreground">{t("inviteOtherAccountHelp")}</p>
      </div>
    );
  }
  if (mode === "signedIn") {
    return (
      <Button type="button" disabled={busy} onClick={() => void acceptSignedIn()} data-testid="invite-accept">
        {t("acceptInvite")}
      </Button>
    );
  }
  return (
    <form onSubmit={handleSubmit(createAndAccept)} className="max-w-sm space-y-3" data-testid="invite-create-form">
      <p className="text-sm text-muted-foreground">{t("inviteCreateAccount", { email: maskedEmail })}</p>
      <div>
        <label htmlFor={`${ids}-name`} className="block text-sm font-medium">
          {t("accountName")}
        </label>
        <input id={`${ids}-name`} className="h-9 w-full rounded border bg-background px-2" autoComplete="name" {...register("name")} data-testid="invite-name" />
        {errors.name && <p className="text-xs text-red-700">{t("accountNameRequired")}</p>}
      </div>
      <div>
        <label htmlFor={`${ids}-email`} className="block text-sm font-medium">
          {t("accountEmail")}
        </label>
        <input
          id={`${ids}-email`}
          type="email"
          className="h-9 w-full rounded border bg-background px-2"
          autoComplete="email"
          aria-describedby={`${ids}-email-help`}
          {...register("email")}
          data-testid="invite-email"
        />
        <p id={`${ids}-email-help`} className="text-xs text-muted-foreground">
          {t("accountEmailHelp", { email: maskedEmail })}
        </p>
        {errors.email && <p className="text-xs text-red-700">{t("accountEmailRule")}</p>}
      </div>
      <div>
        <label htmlFor={`${ids}-password`} className="block text-sm font-medium">
          {t("accountPassword")}
        </label>
        <input
          id={`${ids}-password`}
          type="password"
          className="h-9 w-full rounded border bg-background px-2"
          autoComplete="new-password"
          {...register("password")}
          data-testid="invite-password"
        />
        {errors.password && <p className="text-xs text-red-700">{t("accountPasswordRule")}</p>}
      </div>
      <Button type="submit" disabled={isSubmitting} data-testid="invite-create-accept">
        {t("createAndAccept")}
      </Button>
    </form>
  );
}
