"use client";

import { useRouter } from "next/navigation";
import { OwnRegistrations } from "@/components/public/own-registrations";
import type { OwnRegistration } from "@/lib/registration/manage";
import type { RegistrationField } from "@/lib/registration/requirements";

/** One registration opened by its personal link. */
export function ManageClient(props: { slugOrId: string; registration: OwnRegistration; token: string; canChange: boolean; beforeStart: boolean; currency: string; required: readonly RegistrationField[]; schoolTournament: boolean }) {
  const router = useRouter();
  const { registration, ...rest } = props;
  return <OwnRegistrations {...rest} registrations={[registration]} onChanged={() => router.refresh()} />;
}
