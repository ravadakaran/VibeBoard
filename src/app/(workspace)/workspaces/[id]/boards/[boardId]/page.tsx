import Link from "next/link";
import { ArrowLeft, LayoutGrid } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { KanbanBoard } from "@/components/kanban-board";
import { findBoard } from "@/lib/boards";

export default async function BoardPage({ params }: { params: Promise<{ id: string; boardId: string }> }) {
  const [{ id, boardId }, session] = await Promise.all([params, auth()]);
  if (!session) redirect("/login");
  const board = await findBoard({ userId: session.user.id, workspaceId: id, boardId });
  if (!board) notFound();
  const members = board.workspace.memberships.map(({ userId, user }) => ({
    id: userId, name: user.name || user.email || "Workspace member",
  }));
  const tasks = board.tasks.map(({ assignees, dueDate, ...task }) => ({
    ...task,
    dueDate: dueDate?.toISOString().slice(0, 10) ?? null,
    assigneeIds: assignees.map(({ userId }) => userId),
  }));

  return (
    <>
      <Link href={`/workspaces/${id}`} className="back-link"><ArrowLeft size={16} /> {board.workspace.name}</Link>
      <header className="section-heading workspace-heading board-heading">
        <div className="panel-icon"><LayoutGrid size={25} /></div>
        <div><h1>{board.name}</h1></div>
      </header>
      <KanbanBoard workspaceId={id} boardId={boardId} members={members} tasks={tasks} />
    </>
  );
}
