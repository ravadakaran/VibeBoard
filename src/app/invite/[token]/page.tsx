import Link from "next/link";
import { Mail, UserRoundPlus } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { GoogleButton, SignOutButton } from "@/components/account-actions";
import { Brand } from "@/components/brand";
import { buttonStyles } from "@/components/button";
import { JoinForm } from "@/components/forms";
import { isInviteToken, readInvitation } from "@/lib/workspaces";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isInviteToken(token)) notFound();
  const session = await auth();
  const invite = session?.user.email ? await readInvitation(token, session.user.email) : null;
  if (invite?.kind === "available" && invite.accepted) redirect(`/workspaces/${invite.workspace.id}`);

  return (
    <main className="auth-shell">
      <Brand />
      <div className="auth-card">
        <div className="panel-icon"><Mail size={23} /></div>
        {invite?.kind === "available" ? (
          <>
            <h1>Join {invite.workspace.name}</h1>
            <p>You’re signed in as {session?.user.email}. Accept to open this workspace.</p>
            <JoinForm token={token} />
          </>
        ) : invite?.kind === "mismatch" ? (
          <>
            <h1>Switch Google accounts</h1>
            <p>This invite was sent to a different email. Sign in with the Google account that received it.</p>
            <SignOutButton token={token} />
          </>
        ) : session ? (
          <>
            <h1>Invitation unavailable</h1>
            <p>Ask the workspace owner to send you a new invite link.</p>
            <Link href="/dashboard" className={buttonStyles({ variant: "secondary" })}>Go to workspaces</Link>
          </>
        ) : (
          <>
            <h1>You’re invited</h1>
            <p>Sign in with the Google account your teammate used for this invitation.</p>
            <GoogleButton token={token} />
          </>
        )}
      </div>
    </main>
  );
}
