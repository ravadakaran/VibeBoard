import Link from "next/link";
import { ArrowRight, ArrowUpRight, CircleDot, Layers2, LayoutGrid, Plus, UsersRound } from "lucide-react";
import { Brand } from "@/components/brand";
import { buttonStyles } from "@/components/button";

const sampleWorkspaces = [
  { name: "Studio North", description: "A home for the design team.", count: 4, color: "violet" },
  { name: "Product Launch", description: "Everything for the spring release.", count: 6, color: "mint" },
  { name: "The Workshop", description: "A place to shape new ideas.", count: 3, color: "peach" },
];

function WorkspacePreview() {
  return (
    <div className="preview-wrap" id="workspace-preview">
      <div className="preview-frame" role="img" aria-label="A sample VibeBoard dashboard showing three team workspaces and a New workspace button">
        <div className="preview-top" aria-hidden="true">
          <div><span className="preview-logo">V</span><strong>VibeBoard</strong></div>
          <div className="preview-avatar">AL</div>
        </div>
        <div className="preview-body" aria-hidden="true">
          <div className="preview-nav">
            <span><LayoutGrid size={15} /> Workspaces</span>
            <span><Plus size={15} /> New workspace</span>
          </div>
          <div className="preview-main">
            <div className="preview-heading"><div><strong>Your workspaces</strong><p>Open a workspace or start one for your team.</p></div><span><Plus size={14} /> New workspace</span></div>
            <div className="preview-grid">
              {sampleWorkspaces.map((workspace) => (
                <div key={workspace.name} className="preview-card">
                  <div className="preview-card-top"><span className={workspace.color}><Layers2 size={19} /></span><ArrowUpRight size={15} /></div>
                  <strong>{workspace.name}</strong>
                  <p>{workspace.description}</p>
                  <div className="preview-meta"><UsersRound size={13} /> {workspace.count} members</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="landing">
      <header className="landing-header">
        <Brand />
        <nav aria-label="Main navigation">
          <Link className="landing-nav-link" href="#workspace-preview">Workspace preview</Link>
          <Link href="/login" className={buttonStyles({ variant: "secondary" })}>Sign in <ArrowUpRight size={16} /></Link>
        </nav>
      </header>
      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-grid">
            <div className="hero-main">
              <h1 id="hero-title">Good work<br />starts here<span>.</span></h1>
              <div className="hero-side">
                <p>Create a workspace, invite your teammates, and give your work a place to live.</p>
                <Link href="/login" className={buttonStyles()}>Get started <ArrowRight size={19} /></Link>
              </div>
            </div>
            <WorkspacePreview />
          </div>
        </section>
        <section className="landing-features" aria-label="Workspace features">
          <div><Layers2 size={25} /><h2>Make it yours</h2><p>Set up a workspace for every team or project.</p></div>
          <div><UsersRound size={25} /><h2>Bring your team</h2><p>Share an invite link and see who has joined.</p></div>
          <div><CircleDot size={25} /><h2>Pick up anywhere</h2><p>Open your workspaces on your phone or computer.</p></div>
        </section>
      </main>
      <footer className="landing-footer"><Brand /><Link href="/login">Sign in <ArrowUpRight size={15} /></Link></footer>
    </div>
  );
}
