import Link from "next/link";
import { ArrowUpRight, Layers2, Plus, UsersRound } from "lucide-react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { buttonStyles } from "@/components/button";
import { listWorkspaces } from "@/lib/workspaces";

export default async function DashboardPage() {
  const session = await auth();
  if (!session) redirect("/login");
  const memberships = await listWorkspaces(session.user.id);

  return (
    <>
      <header className="section-heading">
        <div><h1>Your workspaces</h1><p>Open a workspace or start one for your team.</p></div>
        <Link href="/workspaces/new" className={buttonStyles()}><Plus size={18} /> New workspace</Link>
      </header>
      {memberships.length ? (
        <div className="workspace-grid">
          {memberships.map(({ role, workspace }) => (
            <Link key={workspace.id} href={`/workspaces/${workspace.id}`} className="workspace-card">
              <div className="card-top"><div className="panel-icon"><Layers2 size={22} /></div><ArrowUpRight size={19} aria-hidden="true" /></div>
              <h2>{workspace.name}</h2>
              {workspace.description && <p>{workspace.description}</p>}
              <div className="card-meta"><span><UsersRound size={16} /> {workspace._count.memberships} {workspace._count.memberships === 1 ? "member" : "members"}</span><span>{role === "OWNER" ? "Owner" : "Member"}</span></div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="empty-workspace">
          <div className="panel-icon"><Layers2 size={25} /></div>
          <h2>Start your first workspace</h2>
          <p>Create a place for your team and invite the people you work with.</p>
          <Link href="/workspaces/new" className={buttonStyles()}><Plus size={18} /> Create workspace</Link>
        </div>
      )}
    </>
  );
}
