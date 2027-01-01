"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";
import {
  assignableRoles,
  canChangeRole,
  canDeleteUser,
  canImpersonateUser,
  canManageTokens,
  canResetPassword,
  type AssignableRole,
} from "@/lib/admin/user-management-ui";
import { ACCOUNT_ROLE, isAdminTier } from "@/lib/roles";
import { roleLabelKey } from "@/components/nav/role-config";
import { UserTokensDialog } from "./user-tokens-dialog";

type Role = AssignableRole;

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  isSystemAdmin: boolean;
  createdAt: string;
}

function roleTagVariant(role: string): string {
  if (role === "ADMIN" || role === "SUPER_ADMIN") return "ok";
  return "muted";
}

export function UserTable({
  currentUserId,
  currentUserRole,
  users: initial,
}: {
  currentUserId: string;
  currentUserRole: string;
  users: UserRow[];
}) {
  const t = useTranslations("admin");
  const tNav = useTranslations("nav");
  const router = useRouter();
  const [users, setUsers] = useState(initial);
  const [creating, setCreating] = useState(false);
  const [tempPassword, setTempPassword] = useState<{
    user: string;
    pwd: string;
  } | null>(null);
  const [fallbackResetLink, setFallbackResetLink] = useState<{
    user: string;
    email: string;
    url: string;
  } | null>(null);
  const [tokensFor, setTokensFor] = useState<{ id: string; name: string } | null>(null);
  const [, startTransition] = useTransition();

  const refresh = async () => {
    const res = await apiFetch<{ users: UserRow[] }>("/api/admin/users", { errorBody: "skip" });
    if (res.ok) {
      const body = res.data;
      setUsers(body.users);
    }
    router.refresh();
  };

  const changeRole = (id: string, role: Role) => {
    startTransition(async () => {
      const res = await apiFetch(`/api/admin/users/${id}`, {
        method: "PATCH",
        body: { role },
        parse: "none",
        errorBody: "lenient",
      });
      if (!res.ok) {
        toast.error(res.error ?? `HTTP ${res.status}`);
        return;
      }
      toast.success(t("roleChanged"));
      await refresh();
    });
  };

  const resetPassword = (id: string, name: string) => {
    startTransition(async () => {
      const res = await apiFetch<{
        email: string;
        smtpConfigured: boolean;
        fallbackUrl: string | null;
      }>(`/api/admin/users/${id}/reset-password`, {
        method: "POST",
        errorBody: "lenient",
      });
      if (!res.ok) {
        toast.error(res.error ?? `HTTP ${res.status}`);
        return;
      }
      const body = res.data;
      if (body.smtpConfigured) {
        toast.success(t("passwordResetEmailSent", { email: body.email }));
      } else if (body.fallbackUrl) {
        setFallbackResetLink({
          user: name,
          email: body.email,
          url: body.fallbackUrl,
        });
      }
    });
  };

  const deleteUser = (id: string, name: string) => {
    if (!confirm(t("confirmDelete", { name }))) return;
    startTransition(async () => {
      const res = await apiFetch(`/api/admin/users/${id}`, { method: "DELETE", parse: "none", errorBody: "lenient" });
      if (!res.ok) {
        toast.error(res.error ?? `HTTP ${res.status}`);
        return;
      }
      toast.success(t("userDeleted"));
      await refresh();
    });
  };

  const impersonate = (id: string, name: string) => {
    if (!confirm(t("confirmImpersonate", { name }))) return;
    startTransition(async () => {
      const res = await apiFetch(`/api/admin/users/${id}/impersonate`, {
        method: "POST",
        parse: "none",
        errorBody: "lenient",
      });
      if (!res.ok) {
        toast.error(res.error ?? `HTTP ${res.status}`);
        return;
      }
      window.location.href = "/";
    });
  };

  return (
    <>
      <div style={{ display: "flex", marginBottom: 14 }}>
        <span style={{ flex: 1 }} />
        <button
          type="button"
          className="bg-btn acc"
          onClick={() => setCreating(true)}
        >
          + {t("addUser")}
        </button>
      </div>

      <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
        <table className="bg-table">
          <thead>
            <tr>
              <th>{t("colName")}</th>
              <th>{t("colEmail")}</th>
              <th>{t("colRole")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const target = {
                role: u.role,
                isSystemAdmin: u.isSystemAdmin,
                isSelf: u.id === currentUserId,
              };
              const impersonateBlocked = !canImpersonateUser(
                currentUserRole,
                target,
              );
              return (
                <tr key={u.id}>
                  <td style={{ fontWeight: 500 }}>
                    {u.name}
                    {u.isSystemAdmin ? (
                      <span
                        className="bg-tag muted"
                        style={{ marginLeft: 8 }}
                      >
                        {t("systemAdmin")}
                      </span>
                    ) : null}
                  </td>
                  <td
                    className="num"
                    style={{ color: "var(--bg-muted)", fontSize: "0.75rem" }}
                  >
                    {u.email}
                  </td>
                  <td>
                    {!canChangeRole(currentUserRole, target) ? (
                      <span className={`bg-tag ${roleTagVariant(u.role)}`}>
                        {tNav(roleLabelKey(u.role))}
                      </span>
                    ) : (
                      <select
                        className="bg-select"
                        style={{ width: 140, padding: "5px 8px" }}
                        value={isAdminTier(u.role) ? u.role : ACCOUNT_ROLE}
                        aria-label={`${t("colRole")}: ${u.name}`}
                        onChange={(e) =>
                          changeRole(u.id, e.target.value as Role)
                        }
                      >
                        {assignableRoles(currentUserRole).map((role) => (
                          <option key={role} value={role}>
                            {tNav(roleLabelKey(role))}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    <button
                      type="button"
                      className="bg-btn ghost sm"
                      disabled={impersonateBlocked}
                      title={
                        impersonateBlocked && !target.isSelf
                          ? t("impersonateBlockedAdmin")
                          : undefined
                      }
                      onClick={() => impersonate(u.id, u.name)}
                    >
                      {t("impersonate")}
                    </button>
                    <button
                      type="button"
                      className="bg-btn ghost sm"
                      style={{ marginLeft: 6 }}
                      disabled={!canResetPassword(currentUserRole, target)}
                      onClick={() => resetPassword(u.id, u.name)}
                    >
                      {t("resetPassword")}
                    </button>
                    <button
                      type="button"
                      className="bg-btn ghost sm"
                      style={{ marginLeft: 6 }}
                      data-testid="admin-user-tokens"
                      aria-label={`${t("tokensAction")}: ${u.name}`}
                      disabled={!canManageTokens(currentUserRole, target)}
                      onClick={() => setTokensFor({ id: u.id, name: u.name })}
                    >
                      {t("tokensAction")}
                    </button>
                    <button
                      type="button"
                      className="bg-btn ghost sm"
                      style={{ marginLeft: 6, color: "var(--bg-err)" }}
                      disabled={!canDeleteUser(currentUserRole, target)}
                      onClick={() => deleteUser(u.id, u.name)}
                    >
                      {t("delete")}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {creating ? (
        <CreateUserDialog
          callerRole={currentUserRole}
          onClose={() => setCreating(false)}
          onCreated={async (info) => {
            setCreating(false);
            setTempPassword(info);
            await refresh();
          }}
        />
      ) : null}

      {tempPassword ? (
        <TempPasswordDialog
          user={tempPassword.user}
          password={tempPassword.pwd}
          onClose={() => setTempPassword(null)}
        />
      ) : null}

      {tokensFor ? (
        <UserTokensDialog user={tokensFor} onClose={() => setTokensFor(null)} />
      ) : null}

      {fallbackResetLink ? (
        <FallbackResetLinkDialog
          user={fallbackResetLink.user}
          email={fallbackResetLink.email}
          url={fallbackResetLink.url}
          onClose={() => setFallbackResetLink(null)}
        />
      ) : null}
    </>
  );
}

function CreateUserDialog({
  callerRole,
  onClose,
  onCreated,
}: {
  callerRole: string;
  onClose: () => void;
  onCreated: (info: { user: string; pwd: string }) => void;
}) {
  const t = useTranslations("admin");
  const tNav = useTranslations("nav");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("ARBITER");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        user: { name: string };
        tempPassword: string;
      }>("/api/admin/users", {
        method: "POST",
        body: { email, name, role },
        errorBody: "lenient",
      });
      if (!res.ok) {
        toast.error(res.error ?? `HTTP ${res.status}`);
        return;
      }
      const body = res.data;
      onCreated({ user: body.user.name, pwd: body.tempPassword });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,.4)",
      }}
    >
      <div
        className="bg-form-card"
        style={{ width: "100%", maxWidth: 420, margin: 0 }}
      >
        <h2>{t("addUser")}</h2>
        <div className="bg-field" style={{ marginBottom: 10 }}>
          <label className="bg-label" htmlFor="create-user-email">
            {t("colEmail")}
          </label>
          <input
            id="create-user-email"
            type="email"
            className="bg-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="bg-field" style={{ marginBottom: 10 }}>
          <label className="bg-label" htmlFor="create-user-name">
            {t("colName")}
          </label>
          <input
            id="create-user-name"
            type="text"
            className="bg-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="bg-field" style={{ marginBottom: 14 }}>
          <label className="bg-label" htmlFor="create-user-role">
            {t("colRole")}
          </label>
          <select
            id="create-user-role"
            className="bg-select"
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
          >
            {assignableRoles(callerRole).map((r) => (
              <option key={r} value={r}>
                {tNav(roleLabelKey(r))}
              </option>
            ))}
          </select>
        </div>
        <div
          style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}
        >
          <button type="button" className="bg-btn ghost" onClick={onClose}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="bg-btn acc"
            onClick={submit}
            disabled={submitting || !email || !name}
          >
            {t("create")}
          </button>
        </div>
      </div>
    </div>
  );
}

function TempPasswordDialog({
  user,
  password,
  onClose,
}: {
  user: string;
  password: string;
  onClose: () => void;
}) {
  const t = useTranslations("admin");
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,.4)",
      }}
    >
      <div
        className="bg-form-card"
        style={{ width: "100%", maxWidth: 420, margin: 0 }}
      >
        <h2>{t("tempPasswordTitle")}</h2>
        <p
          style={{
            color: "var(--bg-muted)",
            fontSize: "0.8125rem",
            marginBottom: 10,
          }}
        >
          {t("tempPasswordHint", { name: user })}
        </p>
        <code
          style={{
            display: "block",
            fontFamily: "var(--bg-mono)",
            fontSize: "0.8125rem",
            background: "var(--bg-bg2)",
            padding: "8px 12px",
            userSelect: "all",
            wordBreak: "break-all",
            marginBottom: 14,
          }}
        >
          {password}
        </code>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" className="bg-btn acc" onClick={onClose}>
            {t("close")}
          </button>
        </div>
      </div>
    </div>
  );
}

function FallbackResetLinkDialog({
  user,
  email,
  url,
  onClose,
}: {
  user: string;
  email: string;
  url: string;
  onClose: () => void;
}) {
  const t = useTranslations("admin");
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,.4)",
      }}
    >
      <div
        className="bg-form-card"
        style={{ width: "100%", maxWidth: 520, margin: 0 }}
      >
        <h2>{t("passwordResetFallbackTitle")}</h2>
        <p
          style={{
            color: "var(--bg-muted)",
            fontSize: "0.8125rem",
            marginBottom: 10,
          }}
        >
          {t("passwordResetFallbackHint", { name: user, email })}
        </p>
        <code
          style={{
            display: "block",
            fontFamily: "var(--bg-mono)",
            fontSize: "0.75rem",
            background: "var(--bg-bg2)",
            padding: "8px 12px",
            userSelect: "all",
            wordBreak: "break-all",
            marginBottom: 14,
          }}
        >
          {url}
        </code>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" className="bg-btn acc" onClick={onClose}>
            {t("close")}
          </button>
        </div>
      </div>
    </div>
  );
}
