import { Navbar } from "@/components/nav/navbar";

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Navbar variant="public" />
      {children}
    </>
  );
}
