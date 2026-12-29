import type { Prisma } from "@prisma/client";
import { boardFilter, type BoardAccess } from "@/lib/boards";
import { prisma } from "@/lib/db";
import type { TaskComment } from "@/lib/task-comments";

export type CommentAccess = BoardAccess & { taskId: string };

function taskFilter(access: CommentAccess): Prisma.TaskWhereInput {
  return { id: access.taskId, board: boardFilter(access) };
}

export async function listTaskComments(access: CommentAccess): Promise<TaskComment[] | null> {
  const result = await prisma.$transaction((transaction) => transaction.task.findFirst({
    where: taskFilter(access),
    select: {
      board: {
        select: { workspace: { select: { memberships: { where: { userId: access.userId }, select: { role: true } } } } },
      },
      comments: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, authorId: true, author: { select: { name: true, email: true } }, body: true, createdAt: true, editedAt: true },
      },
    },
  }), { isolationLevel: "RepeatableRead" });
  if (!result) return null;
  const owner = result.board.workspace.memberships[0]?.role === "OWNER";
  return result.comments.map(({ authorId, author, createdAt, editedAt, ...comment }) => ({
    ...comment,
    author: author?.name || author?.email || "Former teammate",
    createdAt: createdAt.toISOString(),
    editedAt: editedAt?.toISOString() ?? null,
    canEdit: authorId === access.userId,
    canDelete: owner || authorId === access.userId,
  }));
}

export function addTaskComment(access: CommentAccess, id: string, body: string) {
  return prisma.$transaction(async (transaction) => {
    const task = await transaction.task.findFirst({ where: taskFilter(access), select: { id: true } });
    if (!task) return "missing";
    const inserted = await transaction.taskComment.createMany({
      data: { id, taskId: task.id, authorId: access.userId, body },
      skipDuplicates: true,
    });
    if (inserted.count) return "created";
    const existing = await transaction.taskComment.findFirst({
      where: { id, taskId: task.id, authorId: access.userId, body },
      select: { id: true },
    });
    return existing ? "unchanged" : "conflict";
  });
}

export async function editTaskComment(access: CommentAccess, id: string, body: string) {
  const where = { id, task: taskFilter(access) };
  const result = await prisma.taskComment.updateMany({
    where: { ...where, authorId: access.userId, body: { not: body } },
    data: { body, editedAt: new Date() },
  });
  if (result.count) return "updated";
  const existing = await prisma.taskComment.findFirst({ where, select: { authorId: true } });
  if (!existing) return "missing";
  return existing.authorId === access.userId ? "unchanged" : "forbidden";
}

export async function removeTaskComment(access: CommentAccess, id: string) {
  const where = { id, task: taskFilter(access) };
  const result = await prisma.taskComment.deleteMany({
    where: {
      ...where,
      OR: [
        { authorId: access.userId },
        { task: { board: { workspace: { memberships: { some: { userId: access.userId, role: "OWNER" } } } } } },
      ],
    },
  });
  if (result.count) return "deleted";
  return await prisma.taskComment.findFirst({ where, select: { id: true } }) ? "forbidden" : "missing";
}
