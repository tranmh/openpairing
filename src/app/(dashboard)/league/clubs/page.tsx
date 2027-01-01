import { redirect } from "next/navigation";

/** The clubs created by users are the groups of the club directory. */
export default async function LeagueClubsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { q } = await searchParams;
  const params = new URLSearchParams({ view: "groups" });
  if (typeof q === "string" && q) params.set("q", q.slice(0, 200));
  redirect(`/public/clubs?${params}`);
}
