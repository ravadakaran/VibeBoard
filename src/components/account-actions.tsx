import { ArrowUpRight, LogOut } from "lucide-react";
import { googleSignIn, logOut } from "@/app/actions";
import { Button } from "@/components/button";

export function GoogleButton({ token }: { token?: string }) {
  return (
    <form action={googleSignIn}>
      {token && <input type="hidden" name="invite" value={token} />}
      <Button variant="secondary" className="google-button" type="submit">
        <span className="google-g" aria-hidden="true">G</span> Continue with Google <ArrowUpRight size={16} aria-hidden="true" />
      </Button>
    </form>
  );
}

export function SignOutButton({ token }: { token?: string }) {
  return (
    <form action={logOut}>
      {token && <input type="hidden" name="invite" value={token} />}
      <Button variant="quiet" type="submit"><LogOut size={16} />{token ? "Use another account" : "Sign out"}</Button>
    </form>
  );
}
