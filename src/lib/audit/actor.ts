import { createHash } from "node:crypto";

export type Actor =
  | { kind: "USER"; userId: string }
  | { kind: "SYSTEM"; label: string }
  | { kind: "PORTAL_PLAYER"; emailHash: string };

type SessionLike = { user?: { id?: string | null } | null } | null | undefined;

export function userActor(input: SessionLike | string): Actor {
  if (typeof input === "string" && input.length > 0) {
    return { kind: "USER", userId: input };
  }
  const id = input && typeof input === "object" ? input.user?.id ?? null : null;
  if (!id) throw new Error("userActor: missing userId");
  return { kind: "USER", userId: id };
}

export function systemActor(label: string): Actor {
  if (!label || label.length === 0) throw new Error("systemActor: label required");
  return { kind: "SYSTEM", label };
}

export function hashEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  return createHash("sha256").update(normalized).digest("hex").slice(0, 12);
}

export function portalActor(email: string): Actor {
  return { kind: "PORTAL_PLAYER", emailHash: hashEmail(email) };
}
