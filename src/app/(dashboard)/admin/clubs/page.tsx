import { ClubsAdmin } from "@/components/admin/clubs-admin";
import { requireAdminPage } from "@/lib/page-guards/admin";

export default async function AdminClubsPage() {
  await requireAdminPage();
  return <ClubsAdmin />;
}
