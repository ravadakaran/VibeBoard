import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { BoardForm } from "@/components/board-forms";
import { prisma } from "@/lib/db";

export default async function NewBoardPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, session] = await Promise.all([params, auth()]);
  if (!session) redirect("/login");
  const membership = await prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId: id, userId: session.user.id } },
    select: { workspace: { select: { name: true } } },
  });
  if (!membership) notFound();

  return (
    <>
      <Link href={`/workspaces/${id}`} className="back-link"><ArrowLeft size={16} /> {membership.workspace.name}</Link>
      <header className="section-heading"><div><h1>Create a board</h1><p>Organize tasks by what’s planned, in progress, or done.</p></div></header>
      <section className="surface narrow-surface" aria-label="Board details"><BoardForm workspaceId={id} /></section>
    </>
  );
}
