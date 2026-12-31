"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { boardNameSchema, changeTaskStatus, createBoard, idSchema, parseTask, removeTask, saveTask, statusSchema } from "@/lib/boards";
import type { TaskStatus } from "@prisma/client";

export type BoardActionState = { error?: string; saved?: boolean };

function boardPath(workspaceId: string, boardId: string) {
  return `/workspaces/${workspaceId}/boards/${boardId}`;
}

export async function addBoard(workspaceId: string, _: BoardActionState, form: FormData): Promise<BoardActionState> {
  const session = await auth();
  if (!session) redirect("/login");
  const name = boardNameSchema.safeParse(form.get("name"));
  if (!name.success || !idSchema.safeParse(workspaceId).success) return { error: "Enter a board name up to 70 characters." };

  let board;
  try {
    board = await createBoard(workspaceId, session.user.id, name.data);
  } catch {
    return { error: "Could not create the board. Try again." };
  }
  if (!board) return { error: "This workspace is unavailable." };
  revalidatePath(`/workspaces/${workspaceId}`);
  redirect(boardPath(workspaceId, board.id));
}

export async function submitTask(
  workspaceId: string,
  boardId: string,
  edit: { id: string; originalStatus: TaskStatus } | null,
  generation: number,
  _: BoardActionState,
  form: FormData,
): Promise<BoardActionState> {
  const session = await auth();
  if (!session) return { error: "Sign in again to save your task." };
  const input = parseTask(form);
  if (!input.success) {
    const field = input.error.issues[0]?.path[0];
    if (field === "labels") return { error: "Use up to 8 labels, with a maximum of 24 characters per label." };
    if (field === "dueDate") return { error: "Enter a valid due date." };
    if (field === "assigneeIds") return { error: "Select assignees from this workspace." };
    return { error: "Check the title, description, status and priority before saving." };
  }
  if (!idSchema.safeParse(workspaceId).success || !idSchema.safeParse(boardId).success ||
      (edit && (!idSchema.safeParse(edit.id).success || !statusSchema.safeParse(edit.originalStatus).success))) {
    return { error: "This task or board is unavailable." };
  }

  try {
    const result = await saveTask({ userId: session.user.id, workspaceId, boardId }, input.data, generation, edit ?? undefined);
    if (result === "assignees") return { error: "Select assignees from this workspace." };
    if (result === "stale") return { error: "The board was restored. Reopen the task before editing." };
    if (result !== "saved") return { error: "This task or board is unavailable." };
  } catch {
    return { error: "Could not save the task. Try again." };
  }
  revalidatePath(boardPath(workspaceId, boardId));
  revalidatePath(`/workspaces/${workspaceId}`);
  return { saved: true };
}

export async function moveTask(workspaceId: string, boardId: string, taskId: string, status: TaskStatus, generation: number): Promise<BoardActionState> {
  const session = await auth();
  if (!session) return { error: "Sign in again to move your task." };
  const parsed = statusSchema.safeParse(status);
  if (!parsed.success || ![workspaceId, boardId, taskId].every((id) => idSchema.safeParse(id).success)) {
    return { error: "This task or destination is unavailable." };
  }
  try {
    const outcome = await changeTaskStatus({ userId: session.user.id, workspaceId, boardId }, taskId, parsed.data, generation);
    if (outcome === "stale") return { error: "The board was restored. Refresh it before moving a task." };
    if (outcome !== "saved") return { error: "This task or board is unavailable." };
  } catch {
    return { error: "Could not move the task. Try again." };
  }
  revalidatePath(boardPath(workspaceId, boardId));
  return { saved: true };
}

export async function deleteTask(workspaceId: string, boardId: string, taskId: string, generation: number): Promise<BoardActionState> {
  const session = await auth();
  if (!session) return { error: "Sign in again to delete your task." };
  if (![workspaceId, boardId, taskId].every((id) => idSchema.safeParse(id).success)) {
    return { error: "This task or board is unavailable." };
  }
  try {
    const outcome = await removeTask({ userId: session.user.id, workspaceId, boardId }, taskId, generation);
    if (outcome === "stale") return { error: "The board was restored. Reopen the task before deleting it." };
    if (outcome !== "saved") return { error: "This task or board is unavailable." };
  } catch {
    return { error: "Could not delete the task. Try again." };
  }
  revalidatePath(boardPath(workspaceId, boardId));
  revalidatePath(`/workspaces/${workspaceId}`);
  return { saved: true };
}
