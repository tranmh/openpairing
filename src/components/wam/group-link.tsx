"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { hrefWithGroup } from "@/lib/wam/group-href";

/** A link between the areas of a tournament that keeps `?group=`. */
export function GroupLink({ href, ...props }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  return <Link {...props} href={hrefWithGroup(href, useSearchParams()?.get("group"))} />;
}
