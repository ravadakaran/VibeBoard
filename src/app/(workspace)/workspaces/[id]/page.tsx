import Link from "next/link";
import { ArrowLeft, Layers2, UserRoundPlus, UsersRound } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { initials } from "@/components/app-frame";
import { InvitationForm } from "@/components/forms";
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
