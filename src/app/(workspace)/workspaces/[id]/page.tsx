import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Layers2, LayoutGrid, PenTool, Plus, UserRoundPlus, UsersRound } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { initials } from "@/lib/initials";
import { InvitationForm } from "@/components/forms";
import { buttonStyles } from "@/components/button";
import { findWorkspace } from "@/lib/workspaces";

export default async function WorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, session] = await Promise.all([params, auth()]);
  if (!session) redirect("/login");
  const membership = await findWorkspace(session.user.id, id);
  if (!membership) notFound();
  const { workspace } = membership;

  return (
    <>
      <Link href="/dashboard" className="back-link"><ArrowLeft size={16} /> All workspaces</Link>
      <header className="section-heading workspace-heading">
        <div className="panel-icon"><Layers2 size={29} /></div>
        <div><h1>{workspace.name}</h1>{workspace.description && <p>{workspace.description}</p>}</div>
      </header>
      <section className="workspace-boards" aria-labelledby="workspace-boards-title">
        <div className="workspace-boards-header">
          <h2 id="workspace-boards-title">Boards</h2>
          <Link href={`/workspaces/${id}/boards/new`} className={buttonStyles()}><Plus size={18} /> New board</Link>
        </div>
        {workspace.boards.length ? (
          <div className="workspace-grid">
            {workspace.boards.map((board) => (
              <Link href={`/workspaces/${id}/boards/${board.id}`} className="workspace-card board-link" key={board.id}>
                <span className="panel-icon"><LayoutGrid size={19} /></span>
                <div><h3>{board.name}</h3><p>{board._count.tasks} {board._count.tasks === 1 ? "task" : "tasks"}</p></div>
                <ArrowUpRight size={18} aria-hidden="true" />
              </Link>
            ))}
          </div>
        ) : (
          <p className="surface board-empty-state"><LayoutGrid size={20} /> Create a board to start tracking tasks.</p>
        )}
      </section>
      <section className="workspace-boards" aria-labelledby="workspace-whiteboards-title">
        <div className="workspace-boards-header">
          <h2 id="workspace-whiteboards-title">Whiteboards</h2>
          <Link href={`/workspaces/${id}/whiteboards/new`} className={buttonStyles()}><Plus size={18} /> New whiteboard</Link>
        </div>
        {workspace.whiteboards.length ? (
          <div className="workspace-grid">
            {workspace.whiteboards.map((board) => (
              <Link href={`/workspaces/${id}/whiteboards/${board.id}`} className="workspace-card board-link" key={board.id}>
                <span className="panel-icon"><PenTool size={19} /></span>
                <h3>{board.name}</h3>
                <ArrowUpRight size={18} aria-hidden="true" />
              </Link>
            ))}
          </div>
        ) : <p className="surface board-empty-state"><PenTool size={20} /> Create a whiteboard to sketch with your team.</p>}
      </section>
      <div className="workspace-detail">
        <section className="surface">
          <h2><UsersRound size={20} /> Members <span className="count">{workspace.memberships.length}</span></h2>
          <ul className="member-list">
            {workspace.memberships.map(({ userId, user, role }) => (
              <li key={userId}>
                <span className="user-avatar">{initials(user.name || user.email || "Member")}</span>
                <div><strong>{user.name || user.email}</strong>{user.name && <span className="member-email">{user.email}</span>}</div>
                <span className="role">{role === "OWNER" ? "Owner" : "Member"}</span>
              </li>
            ))}
          </ul>
        </section>
        {membership.role === "OWNER" && (
          <section className="surface">
            <h2><UserRoundPlus size={20} /> Invite a teammate</h2>
            <p className="surface-note">Create a link for the email they use to sign in with Google.</p>
            <InvitationForm workspaceId={id} />
          </section>
        )}
      </div>
    </>
  );
}
