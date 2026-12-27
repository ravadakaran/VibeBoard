"use client";

import { useActionState, useState } from "react";
import { ArrowRight, Check, Copy, Link2, Plus } from "lucide-react";
import { addInvitation, addWorkspace, joinWorkspace } from "@/app/actions";
import { Button } from "@/components/button";

export function WorkspaceForm() {
  const [state, action, pending] = useActionState(addWorkspace, {});
  return (
    <form action={action} className="form-stack">
      <label>Workspace name<input name="name" placeholder="e.g. Studio North" required maxLength={70} /></label>
      <label>Description <span className="optional">Optional</span>
        <textarea name="description" placeholder="What will your team work on here?" maxLength={240} rows={3} />
      </label>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      <Button disabled={pending} type="submit"><Plus size={17} />{pending ? "Creating…" : "Create workspace"}</Button>
    </form>
  );
}

function InviteLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopyFailed(true);
    }
  }

  return (
    <div className="invite-result">
      <label htmlFor="share-link">Invite link</label>
      <div className="copy-row">
        <input id="share-link" value={url} readOnly onFocus={(event) => event.currentTarget.select()} />
        <Button variant="secondary" type="button" onClick={copy}>
          {copied ? <Check size={17} /> : <Copy size={17} />}{copied ? "Copied" : "Copy link"}
        </Button>
      </div>
      <p role="status">{copyFailed ? "Select the link to copy it manually." : copied ? "Link copied. Share it with your teammate." : "Share this link with your teammate. It expires in 7 days."}</p>
    </div>
  );
}

export function InvitationForm({ workspaceId }: { workspaceId: string }) {
  const [state, action, pending] = useActionState(addInvitation.bind(null, workspaceId), {});
  return (
    <div className="form-stack">
      <form action={action} className="form-stack">
        <label>Teammate’s email<input name="email" type="email" placeholder="name@example.com" required maxLength={254} /></label>
        {state.error && <p className="form-error" role="alert">{state.error}</p>}
        <Button type="submit" disabled={pending}><Link2 size={17} />{pending ? "Creating link…" : "Create invite link"}</Button>
      </form>
      {state.inviteUrl && <InviteLink key={state.inviteUrl} url={state.inviteUrl} />}
    </div>
  );
}

export function JoinForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(joinWorkspace.bind(null, token), {});
  return (
    <form action={action} className="form-stack">
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      <Button disabled={pending} type="submit">{pending ? "Joining…" : "Accept invitation"}<ArrowRight size={17} /></Button>
    </form>
  );
}
