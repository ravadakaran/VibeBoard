"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth, signIn, signOut } from "@/auth";
import { acceptInvitation, createInvitation, createWorkspace, isInviteToken } from "@/lib/workspaces";

export type FormState = { error?: string; inviteUrl?: string };

export async function googleSignIn(form: FormData) {
  const token = form.get("invite");
  const redirectTo = typeof token === "string" && isInviteToken(token)
    ? `/invite/${token}` : "/dashboard";
  await signIn("google", { redirectTo });
}

export async function logOut(form: FormData) {
  const token = form.get("invite");
  const redirectTo = typeof token === "string" && isInviteToken(token)
    ? `/invite/${token}` : "/";
  await signOut({ redirectTo });
}

const workspaceInput = z.object({
  name: z.string().trim().min(1, "Enter a workspace name.").max(70),
  description: z.string().trim().max(240).optional(),
});

export async function addWorkspace(_: FormState, form: FormData): Promise<FormState> {
  const session = await auth();
  if (!session) redirect("/login");
  const parsed = workspaceInput.safeParse({
    name: form.get("name"), description: form.get("description") ?? undefined,
  });
  if (!parsed.success) return { error: "Enter a name up to 70 characters and a description up to 240 characters." };

  let workspace;
  try {
    workspace = await createWorkspace(session.user.id, parsed.data.name, parsed.data.description || undefined);
  } catch {
    return { error: "The workspace could not be created. Try again." };
  }
  revalidatePath("/dashboard");
  redirect(`/workspaces/${workspace.id}`);
}

export async function addInvitation(workspaceId: string, _: FormState, form: FormData): Promise<FormState> {
  const session = await auth();
  if (!session) redirect("/login");
  const email = z.email().max(254).safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  if (!email.success) return { error: "Enter a valid email address." };

  try {
    const base = new URL(process.env.AUTH_URL ?? "");
    if (!["http:", "https:"].includes(base.protocol)) return { error: "The workspace URL is unavailable." };
    const token = await createInvitation(session.user.id, workspaceId, email.data);
    return token
      ? { inviteUrl: new URL(`/invite/${token}`, base).href }
      : { error: "Only workspace owners can create invites." };
  } catch {
    return { error: "The invite could not be created. Try again." };
  }
}

export async function joinWorkspace(token: string, _: FormState): Promise<FormState> {
  const session = await auth();
  if (!session) redirect(isInviteToken(token) ? `/invite/${token}` : "/login");
  if (!session.user.email || !isInviteToken(token)) return { error: "This invitation is unavailable." };

  let workspaceId;
  try {
    workspaceId = await acceptInvitation(token, { id: session.user.id, email: session.user.email });
  } catch {
    return { error: "Could not accept the invitation. Try again." };
  }
  if (!workspaceId) return { error: "This invitation is unavailable for your account." };
  revalidatePath("/dashboard");
  redirect(`/workspaces/${workspaceId}`);
}
