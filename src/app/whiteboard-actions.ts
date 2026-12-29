"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { boardNameSchema, idSchema } from "@/lib/boards";
import { createWhiteboard } from "@/lib/whiteboards";

export async function addWhiteboard(workspaceId: string, _: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const session = await auth();
  if (!session) redirect("/login");
  const name = boardNameSchema.safeParse(form.get("name"));
  if (!name.success) return { error: "Enter a whiteboard name up to 70 characters." };
  if (!idSchema.safeParse(workspaceId).success) return { error: "This workspace is unavailable." };
  let board;
  try {
    board = await createWhiteboard(workspaceId, session.user.id, name.data);
  } catch {
    return { error: "Could not create the whiteboard. Try again." };
  }
  if (!board) return { error: "This workspace is unavailable." };
  revalidatePath(`/workspaces/${workspaceId}`);
  redirect(`/workspaces/${workspaceId}/whiteboards/${board.id}`);
}
