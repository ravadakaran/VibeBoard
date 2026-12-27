import Link from "next/link";
import { Brand } from "@/components/brand";
import { buttonStyles } from "@/components/button";

export default function NotFound() {
  return <main className="auth-shell"><Brand /><div className="auth-card"><h1>Page unavailable</h1><p>Check the link or return to your workspaces.</p><Link href="/dashboard" className={buttonStyles()}>Go to workspaces</Link></div></main>;
}
