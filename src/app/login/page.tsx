import Link from "next/link";
import { ArrowLeft, UserRoundPlus } from "lucide-react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Brand } from "@/components/brand";
import { GoogleButton } from "@/components/account-actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [{ error }, session] = await Promise.all([searchParams, auth()]);
  if (session && !error) redirect("/dashboard");
  return (
    <main className="auth-shell">
      <Brand />
      <div className="auth-card">
        <div className="panel-icon"><UserRoundPlus size={23} /></div>
        <h1>Welcome to VibeBoard.</h1>
        <p>Sign in or create an account to open your workspaces.</p>
        {error && <p role="alert" className="form-error">Google sign-in did not finish. Try again with your Google account.</p>}
        <GoogleButton />
      </div>
      <Link href="/" className="back-link"><ArrowLeft size={16} /> Back to home</Link>
    </main>
  );
}
