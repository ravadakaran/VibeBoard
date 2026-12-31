import Link from "next/link";
import { ArrowLeft, PenTool } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { Whiteboard } from "@/components/whiteboard";
import { BoardHistory } from "@/components/board-history";
import { findWhiteboard, whiteboardElements } from "@/lib/whiteboards";

export default async function WhiteboardPage({ params }: { params: Promise<{ id: string; whiteboardId: string }> }) {
  const [{ id, whiteboardId }, session] = await Promise.all([params, auth()]);
  if (!session) redirect("/login");
  const board = await findWhiteboard({ workspaceId: id, boardId: whiteboardId, userId: session.user.id });
  if (!board) notFound();

  return (
    <div className="whiteboard-page">
      <Link href={`/workspaces/${id}`} className="back-link"><ArrowLeft size={16} /> {board.workspace.name}</Link>
      <header className="section-heading workspace-heading board-heading">
        <div className="panel-icon"><PenTool size={25} /></div>
        <h1>{board.name}</h1>
        <BoardHistory workspaceId={id} boardId={whiteboardId} kind="whiteboard" />
      </header>
      <Whiteboard key={whiteboardId} workspaceId={id} whiteboardId={whiteboardId} initialItems={whiteboardElements(board.document)} initialGeneration={board.generation} />
    </div>
  );
}
