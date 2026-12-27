import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { WorkspaceForm } from "@/components/forms";

export default function NewWorkspacePage() {
  return (
    <>
      <Link href="/dashboard" className="back-link"><ArrowLeft size={16} /> Workspaces</Link>
      <header className="section-heading"><div><h1>Create a workspace</h1><p>Give your team a place to work together.</p></div></header>
      <section className="surface narrow-surface" aria-label="Workspace details"><WorkspaceForm /></section>
    </>
  );
}
