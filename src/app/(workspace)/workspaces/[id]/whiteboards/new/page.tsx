import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { BoardForm } from "@/components/board-forms";
import { prisma } from "@/lib/db";

export default async function NewWhiteboardPage({ params }: { params: Promise<{ id: string }> }) {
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
      <header className="section-heading"><h1>Create a whiteboard</h1></header>
      <section className="surface narrow-surface" aria-label="Whiteboard details"><BoardForm workspaceId={id} whiteboard /></section>
    </>
  );
}
