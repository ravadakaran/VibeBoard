import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { AppFrame } from "@/components/app-frame";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session) redirect("/login");
  return <AppFrame user={session.user}>{children}</AppFrame>;
}
