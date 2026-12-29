import { Navbar } from "@/components/nav/navbar";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <Navbar variant="dashboard" />
      <div className="flex-1">{children}</div>
    </>
  );
}
