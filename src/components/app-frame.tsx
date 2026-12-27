import type { ReactNode } from "react";
import Link from "next/link";
import { LayoutGrid, Plus } from "lucide-react";
import { Brand } from "@/components/brand";
import { SignOutButton } from "@/components/account-actions";

export function initials(value: string) {
  return value.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "V";
}

export function AppFrame({ user, children }: { user: { name?: string | null; email?: string | null }; children: ReactNode }) {
  const name = user.name || user.email || "Your account";
  return (
    <div className="workspace-shell">
      <a href="#content" className="skip-link">Skip to content</a>
      <header className="app-header">
        <Brand href="/dashboard" />
        <div className="account-bar">
          <span className="user-avatar">{initials(name)}</span>
          <span className="account-name">{name}</span>
          <SignOutButton />
        </div>
      </header>
      <div className="app-body">
        <nav className="app-nav" aria-label="Workspace navigation">
          <Link href="/dashboard"><LayoutGrid size={18} /> Workspaces</Link>
          <Link href="/workspaces/new"><Plus size={18} /> New workspace</Link>
        </nav>
        <main id="content" className="app-content">{children}</main>
      </div>
    </div>
  );
}
